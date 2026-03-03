/**
 * Simple rate limiting middleware
 * Limits requests per IP address
 */

const requestCounts = new Map();
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS = 100; // Max requests per window

function rateLimiter(req, res, next) {
  const clientIp = req.ip || req.connection.remoteAddress;
  const now = Date.now();

  // Get or create client record
  let clientData = requestCounts.get(clientIp);

  if (!clientData || (now - clientData.windowStart) > WINDOW_MS) {
    // Start new window
    clientData = {
      windowStart: now,
      count: 1
    };
    requestCounts.set(clientIp, clientData);
    return next();
  }

  // Increment request count
  clientData.count++;

  // Check if limit exceeded
  if (clientData.count > MAX_REQUESTS) {
    return res.status(429).json({
      success: false,
      error: 'Too many requests, please try again later',
      retryAfter: Math.ceil((WINDOW_MS - (now - clientData.windowStart)) / 1000)
    });
  }

  next();
}

// Cleanup old entries every hour
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of requestCounts.entries()) {
    if ((now - data.windowStart) > WINDOW_MS) {
      requestCounts.delete(ip);
    }
  }
}, 60 * 60 * 1000);

module.exports = rateLimiter;
