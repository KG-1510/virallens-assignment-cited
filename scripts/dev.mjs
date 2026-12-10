// Starts the API and the web app together: `npm run dev`.
import { spawn } from "node:child_process";

const children = ["api", "web"].map((name) => spawn("npm", ["run", "dev", "-w", name], { stdio: "inherit" }));
const stop = () => children.forEach((c) => c.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children.forEach((c) => c.on("exit", (code) => code && (stop(), process.exit(code))));
