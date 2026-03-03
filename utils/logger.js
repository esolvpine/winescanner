const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m'
};

function log(emoji, color, label, ...messages) {
  const timestamp = new Date().toLocaleTimeString();
  console.log(`${color}${emoji} [${timestamp}] ${label}:${colors.reset}`, ...messages);
}

const logger = {
  info: (...messages) => log('ℹ️', colors.blue, 'INFO', ...messages),
  success: (...messages) => log('✅', colors.green, 'SUCCESS', ...messages),
  warn: (...messages) => log('⚠️', colors.yellow, 'WARN', ...messages),
  error: (...messages) => log('❌', colors.red, 'ERROR', ...messages),
  debug: (...messages) => {
    if (process.env.NODE_ENV === 'development') {
      log('🔍', colors.cyan, 'DEBUG', ...messages);
    }
  },
  step: (stepNum, ...messages) => log('📋', colors.magenta, `STEP ${stepNum}`, ...messages)
};

module.exports = logger;