module.exports = {
  apps: [
    {
      name: 'aigis',
      script: './index.js',
      watch: true,
      watch_options: {
        usePolling: true
      },
      env: {
        DEV: 1,
        NODE_ENV: 'development',
        TZ: "America/New_York"
      },
      ignore_watch: [
        './node_modules',
        '.gitignore',
        '**/temp',
        '.git',
        './assets',
        './downloads',
        './logs',
        'data'
      ],
      log_type: 'raw',
    }
  ]
}