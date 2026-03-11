module.exports = {
  apps: [
    {
      name: "server",
      script: "cmd.exe",
      args: "/c npm run dev",
      cwd: "D:/SERVER-nodejs",
      autorestart: true,
      watch: false,
      windowsHide: true,
    },
  ],
};
