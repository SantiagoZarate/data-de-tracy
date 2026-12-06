// Prepara un worktree de desarrollo con su propia base, su puerto y una pestaña de Rex.
// Uso: pnpm worktree <rama> [--empty] [--base <ref>] [--no-rex]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const PORT_START = 3100;
const PORT_COUNT = 800;

const USAGE = `Uso: pnpm worktree <rama> [opciones]

Crea un worktree en ~/worktrees/<repo>/<rama>, copia .env.local, prepara una
base SQLite propia (por defecto, una copia de la muestra del worktree principal),
instala dependencias y aplica migraciones.

Después abre una pestaña de Rex con OpenCode a la izquierda y una terminal limpia
a la derecha. Esa terminal tiene PORT configurado, así que \`pnpm dev\` usa el
puerto del worktree. El worktree principal sigue usando el 3011.

Opciones:
  --empty        Crea una base vacía en vez de copiar la muestra
  --base <ref>   Rama o commit desde donde crear la rama (por defecto: main)
  --no-rex       Prepara el worktree sin abrir la pestaña de Rex
  -h, --help     Muestra esta ayuda`;

type Options = {
  branch: string;
  empty: boolean;
  base: string;
  rex: boolean;
};

type WorktreeEntry = {
  path: string;
  branch?: string;
};

type RexCreated = {
  block_ids?: string[];
  session_id?: string;
  window_id?: string;
  initial_windows?: Array<{ block_ids?: string[]; window_id?: string }>;
};

function usage(): never {
  console.log(USAGE);
  process.exit(0);
}

function fail(message: string): never {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

function parseArgs(argv: string[]): Options {
  let branch: string | undefined;
  let empty = false;
  let base = "main";
  let rex = true;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") usage();
    if (arg === "--empty") {
      empty = true;
      continue;
    }
    if (arg === "--no-rex") {
      rex = false;
      continue;
    }
    if (arg === "--base") {
      const value = argv[++index];
      if (!value) fail("Falta el valor de --base.");
      base = value;
      continue;
    }
    if (arg.startsWith("--base=")) {
      base = arg.slice("--base=".length);
      continue;
    }
    if (arg.startsWith("-")) fail(`Opción desconocida: ${arg}`);
    if (branch) fail(`Sobra el argumento: ${arg}`);
    branch = arg;
  }

  if (!branch) fail(`Falta el nombre de la rama.\n\n${USAGE}`);
  return { branch, empty, base, rex };
}

function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): void {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: "inherit",
  });
  if (result.error) fail(`No se pudo ejecutar ${command}: ${result.error.message}`);
  if (result.status !== 0) fail(`Falló ${command} ${args.join(" ")} (código ${result.status}).`);
}

function capture(command: string, args: string[], cwd?: string): string {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (result.error) fail(`No se pudo ejecutar ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    fail(`Falló ${command} ${args.join(" ")} (código ${result.status}).`);
  }
  return result.stdout.trim();
}

function commandExists(name: string): string | undefined {
  const result = spawnSync("which", [name], { encoding: "utf8" });
  if (result.status !== 0) return undefined;
  const path = result.stdout.trim();
  return path || undefined;
}

function refExists(ref: string): boolean {
  return (
    spawnSync("git", ["show-ref", "--verify", "--quiet", ref], { stdio: "ignore" }).status === 0
  );
}

function listWorktrees(): WorktreeEntry[] {
  const output = capture("git", ["worktree", "list", "--porcelain"]);
  return output.split("\n\n").flatMap((block) => {
    if (!block.trim()) return [];
    let path: string | undefined;
    let branch: string | undefined;
    for (const line of block.split("\n")) {
      if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
      if (line.startsWith("branch ")) {
        branch = line.slice("branch ".length).replace("refs/heads/", "");
      }
    }
    return path ? [{ path, branch }] : [];
  });
}

/** Reemplaza (o agrega) una variable sin tocar el resto de .env.local. */
function setEnvValue(content: string, key: string, value: string): string {
  const pattern = new RegExp(`^\\s*#?\\s*${key}\\s*=`);
  const lines = content.split(/\r?\n/).filter((line) => !pattern.test(line));
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  lines.push(`${key}="${value.replaceAll('"', '\\"')}"`, "");
  return lines.join("\n");
}

/** Puerto determinístico por rama, con sondeo lineal si ya está ocupado. */
function portFromBranch(branch: string): number {
  const hash = createHash("sha256").update(branch).digest();
  return PORT_START + (hash.readUInt32BE(0) % PORT_COUNT);
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.once("error", () => resolvePromise(false));
    server.once("listening", () => {
      server.close(() => resolvePromise(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function findPort(branch: string): Promise<number> {
  const start = portFromBranch(branch);
  for (let offset = 0; offset < PORT_COUNT; offset++) {
    const port = PORT_START + ((start - PORT_START + offset) % PORT_COUNT);
    if (await isPortFree(port)) return port;
  }
  fail(`No encontré un puerto libre entre ${PORT_START} y ${PORT_START + PORT_COUNT - 1}.`);
}

function rexJson(args: string[]): RexCreated | undefined {
  const result = spawnSync("rex", args, { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message || `código ${result.status}`;
    console.warn(`Aviso: no pude abrir la pestaña de Rex (${detail}).`);
    return undefined;
  }
  try {
    return JSON.parse(result.stdout) as RexCreated;
  } catch {
    console.warn("Aviso: Rex no devolvió JSON; no abro la pestaña.");
    return undefined;
  }
}

/** Abre OpenCode a la izquierda y una terminal limpia a la derecha. */
function openRex(
  worktreePath: string,
  branch: string,
  port: number,
): { windowId?: string } | undefined {
  if (spawnSync("rex", ["whoami", "--json"], { stdio: "ignore" }).status !== 0) {
    console.warn("Aviso: Rex no está disponible; no abro la pestaña.");
    return undefined;
  }

  const opencode = commandExists("opencode");
  if (!opencode) {
    console.warn("Aviso: no encontré opencode; el panel izquierdo queda como terminal.");
  }

  const portEnv = ["--env", `PORT=${port}`];
  const leftCommand = opencode ? ["--", opencode] : [];
  const rexBlock = process.env.REX_BLOCK;
  let sessionId: string | undefined;
  let windowId: string | undefined;
  let leftBlock: string | undefined;

  if (rexBlock) {
    const created = rexJson([
      "window",
      "new",
      branch,
      "-s",
      rexBlock,
      "-c",
      worktreePath,
      ...portEnv,
      "--interactive",
      "--json",
      ...leftCommand,
    ]);
    windowId = created?.window_id;
    leftBlock = created?.block_ids?.[0];
  } else {
    const created = rexJson([
      "new",
      branch,
      "-c",
      worktreePath,
      "--window",
      branch,
      ...portEnv,
      "--interactive",
      "--json",
      ...leftCommand,
    ]);
    sessionId = created?.session_id;
    windowId = created?.initial_windows?.[0]?.window_id;
    leftBlock = created?.initial_windows?.[0]?.block_ids?.[0];
  }

  if (!leftBlock) {
    console.warn("Aviso: no pude obtener el panel izquierdo de Rex.");
    return undefined;
  }

  rexJson([
    "split",
    ...(sessionId ? ["-s", sessionId] : []),
    "-b",
    leftBlock,
    "--split=right",
    "--ratio",
    "50",
    "-c",
    worktreePath,
    ...portEnv,
    "--label",
    "shell",
    "--json",
  ]);
  return { windowId };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const worktrees = listWorktrees();
  const mainWorktree = worktrees[0];
  if (!mainWorktree) fail("No pude encontrar ningún worktree de git.");

  const repoName = basename(mainWorktree.path);
  const worktreeRoot = process.env.NDT_WORKTREES_DIR ?? join(homedir(), "worktrees", repoName);
  const directoryName = options.branch
    .replaceAll("/", "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!directoryName) fail(`La rama "${options.branch}" no produce un nombre de carpeta válido.`);
  const worktreePath = join(worktreeRoot, directoryName);

  let reused = false;
  if (existsSync(worktreePath)) {
    const current = spawnSync("git", ["-C", worktreePath, "branch", "--show-current"], {
      encoding: "utf8",
    });
    if (current.status !== 0) fail(`Ya existe ${worktreePath} y no es un worktree de git válido.`);
    const currentBranch = current.stdout.trim();
    if (currentBranch !== options.branch) {
      fail(`Ya existe ${worktreePath} con la rama "${currentBranch || "(detached)"}".`);
    }
    reused = true;
    console.log(`Reutilizo el worktree existente en ${worktreePath}.`);
  } else {
    const existing = worktrees.find((entry) => entry.branch === options.branch);
    if (existing) fail(`La rama "${options.branch}" ya está en el worktree ${existing.path}.`);

    mkdirSync(worktreeRoot, { recursive: true });
    if (refExists(`refs/heads/${options.branch}`)) {
      run("git", ["worktree", "add", worktreePath, options.branch]);
    } else if (refExists(`refs/remotes/origin/${options.branch}`)) {
      run("git", [
        "worktree",
        "add",
        "--track",
        "-b",
        options.branch,
        worktreePath,
        `origin/${options.branch}`,
      ]);
    } else {
      run("git", ["worktree", "add", "-b", options.branch, worktreePath, options.base]);
    }
  }

  const envPath = join(worktreePath, ".env.local");
  const sourceEnvPath = join(mainWorktree.path, ".env.local");
  if (!reused) {
    if (existsSync(sourceEnvPath)) {
      copyFileSync(sourceEnvPath, envPath);
    } else {
      console.warn(`Aviso: no hay .env.local en ${mainWorktree.path}; creo uno vacío.`);
      writeFileSync(envPath, "", { mode: 0o600 });
    }
  }
  if (!existsSync(envPath)) writeFileSync(envPath, "", { mode: 0o600 });

  const datosPath = join(worktreePath, ".datos");
  mkdirSync(datosPath, { recursive: true });
  const databasePath = join(datosPath, "local.db");
  const databaseUrl = `file:${databasePath}`;

  const envContent = readFileSync(envPath, "utf8");
  writeFileSync(envPath, setEnvValue(envContent, "TURSO_DATABASE_URL", databaseUrl), {
    mode: 0o600,
  });
  chmodSync(envPath, 0o600);

  if (!reused && !options.empty) {
    const sourceDatabase = join(mainWorktree.path, ".datos", "local.db");
    if (existsSync(sourceDatabase)) {
      console.log("Copio la base de muestra del worktree principal…");
      const backup = spawnSync(
        "sqlite3",
        [sourceDatabase, `.backup '${databasePath.replaceAll("'", "''")}'`],
        { stdio: "inherit" },
      );
      if (backup.error) fail(`No se pudo ejecutar sqlite3: ${backup.error.message}`);
      if (backup.status !== 0) fail("No se pudo copiar .datos/local.db. Probá con --empty.");
    } else {
      console.warn(
        "Aviso: no hay .datos/local.db en el worktree principal; se crea una base vacía.",
      );
    }
  }

  console.log("Instalo dependencias…");
  run("pnpm", ["install", "--frozen-lockfile"], { cwd: worktreePath });

  console.log("Aplico migraciones…");
  run("pnpm", ["db:migrate"], {
    cwd: worktreePath,
    env: { ...process.env, TURSO_DATABASE_URL: databaseUrl },
  });

  const port = await findPort(options.branch);
  writeFileSync(join(datosPath, "dev-port"), `${port}\n`);
  writeFileSync(
    join(datosPath, "worktree.json"),
    `${JSON.stringify(
      { branch: options.branch, path: worktreePath, port, database: databaseUrl },
      null,
      2,
    )}\n`,
  );

  const rex = options.rex ? openRex(worktreePath, options.branch, port) : undefined;

  console.log("");
  console.log(`Worktree listo: ${worktreePath}`);
  console.log(`Rama: ${options.branch}`);
  console.log(`Puerto: ${port} (.datos/dev-port)`);
  console.log(`Base: ${databaseUrl}`);
  if (reused) console.log("El worktree ya existía; conservé su base y sus archivos.");
  if (rex) {
    console.log("Pestaña de Rex: OpenCode a la izquierda, terminal limpia a la derecha.");
    console.log("En la terminal derecha, corré: pnpm dev");
    if (rex.windowId) console.log(`Para cerrarla: rex window close ${rex.windowId}`);
  } else {
    console.log(`Para arrancar a mano: cd ${worktreePath} && pnpm dev -p ${port}`);
  }
  console.log(`Para borrarlo: git worktree remove ${worktreePath}`);
}

await main();
