/**
 * PM2 process list for the production server (Phase 8, docs/deployment.md).
 * Both processes read their secrets from /etc/gulshan-home/app.env (outside the repository);
 * nothing secret lives in this file. Run from the release folder:
 *   pm2 startOrReload ecosystem.config.cjs --update-env
 */
const ENV_FILE = process.env.GH_ENV_FILE || "/etc/gulshan-home/app.env";
const PORT = process.env.GH_PORT || "3000";

module.exports = {
  apps: [
    {
      name: "gh-web",
      // Next.js listens on localhost only; Nginx is the only way in.
      script: "node_modules/next/dist/bin/next",
      args: `start --hostname 127.0.0.1 --port ${PORT}`,
      node_args: `--env-file=${ENV_FILE}`,
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "700M",
      kill_timeout: 10000,
      time: true,
    },
    {
      name: "gh-worker",
      // Outbox, SMS, email, payment checks and timers. Stops cleanly on SIGTERM.
      script: "scripts/worker.ts",
      interpreter: "node",
      node_args: `--env-file=${ENV_FILE} --import tsx`,
      instances: 1,
      max_memory_restart: "300M",
      kill_timeout: 30000,
      time: true,
    },
  ],
};
