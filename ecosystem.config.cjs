/**
 * PM2 process list for the production server (Phase 8, docs/deployment.md).
 * Both processes read their secrets from /etc/gulshan-home/app.env (outside the repository);
 * nothing secret lives in this file. Run from the release folder:
 *   pm2 startOrReload ecosystem.config.cjs --update-env
 */
const ENV_FILE = process.env.GH_ENV_FILE || "/etc/gulshan-home/app.env";
const PORT = process.env.GH_PORT || "3000";
// When PM2 runs as root (a server shared with other apps), run both processes as this user.
// Always start through the "current" symlink, never a release folder: PM2 keeps the folder an app
// was first started in, so a reload after deploy/rollback would otherwise keep running old code.
const CWD = `${process.env.GH_ROOT || "/srv/gulshan-home"}/current`;
const RUN_AS = process.env.GH_RUN_AS ? { uid: process.env.GH_RUN_AS, gid: process.env.GH_RUN_AS } : {};

module.exports = {
  apps: [
    {
      name: "gh-web",
      cwd: CWD,
      ...RUN_AS,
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
      cwd: CWD,
      ...RUN_AS,
      // Outbox, SMS, email, payment checks and timers. Stops cleanly on SIGTERM.
      script: "scripts/worker.ts",
      interpreter: "node",
      node_args: `--env-file=${ENV_FILE} --import tsx`,
      // Without this PM2 runs an app that sets "instances" in cluster mode, where the worker
      // (TypeScript through tsx) exits at once and PM2 marks it "errored".
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "300M",
      kill_timeout: 30000,
      time: true,
    },
  ],
};
