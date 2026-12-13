import { createRequire } from "node:module";

process.env.LUMORA_STORAGE = "netlify";

const require = createRequire(import.meta.url);
const app = require("../../server.js");
await app.locals.ready;

export default app;
