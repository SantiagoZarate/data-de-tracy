import { initBotId } from "botid/client/core";

initBotId({
  protect: [{ path: "/api/conversacion", method: "POST" }],
});
