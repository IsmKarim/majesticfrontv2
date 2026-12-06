/**
 * pm2 process definition for the production server. See docs/DEPLOYMENT.md.
 *
 * Paths go through the `current` symlink on purpose: when deploy/deploy.sh
 * flips it to a new release and runs `pm2 reload`, the new process resolves
 * the symlink afresh and starts the new build.
 *
 * Fork mode, one instance. `next start` is not designed to share a port
 * through pm2's cluster module, and `use cache` keeps its entries in the
 * process's memory: two instances would cache, and be invalidated,
 * separately. A reload is therefore a short restart (a second or two of
 * 502s), not zero-downtime.
 */
const APP_DIR = process.env.APP_DIR || "/srv/majestickeys-front";
// 3001, not 3000: the NovaHousing back office on the same server holds 3000.
const PORT = process.env.PORT || "3001";

module.exports = {
  apps: [
    {
      name: "majestickeys-front",
      cwd: `${APP_DIR}/current`,
      script: `${APP_DIR}/current/node_modules/next/dist/bin/next`,
      // No `--hostname 127.0.0.1`, unlike the back office. The i18n proxy
      // rewrites /about to /fr/about; Next writes that URL with host
      // `localhost`, sees it differ from `127.0.0.1`, takes it for another
      // server and proxies the request to itself over the network. Every
      // French page then costs two requests, or answers 500 where `localhost`
      // resolves to ::1. Without the flag the rewrite stays in-process.
      // The port is therefore bound on every interface: the firewall, not
      // this line, keeps it private (docs/DEPLOYMENT.md, "Server setup").
      args: `start --port ${PORT}`,
      exec_mode: "fork",
      instances: 1,
      env: {
        NODE_ENV: "production",
        PORT,
      },
      // Higher than the back office's 512M: this server renders pages, runs
      // the image optimizer and builds PDF brochures.
      max_memory_restart: "768M",
      // Give in-flight requests time to finish on reload/stop.
      kill_timeout: 10000,
      // Crash-loop guard: a process that dies within 10 s counts as unstable.
      min_uptime: "10s",
      max_restarts: 10,
      exp_backoff_restart_delay: 200,
      time: true,
      merge_logs: true,
      out_file: `${APP_DIR}/shared/logs/out.log`,
      error_file: `${APP_DIR}/shared/logs/error.log`,
    },
  ],
};
