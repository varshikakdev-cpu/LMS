module.exports = {
  apps: [
    {
      name: 'hottn-lms',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3010',
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '2048M',
      env: {
        NODE_ENV: 'production',
        PORT: 3010,
      },
    },
  ],
}
