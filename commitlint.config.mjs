export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // Los mensajes van en español y empiezan con mayúscula.
    "subject-case": [0],
  },
};
