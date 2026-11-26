const { isIP } = require("node:net");
const ipaddr = require("ipaddr.js");

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const REQUESTS_PER_IP = 5;
const REQUESTS_PER_SERVER = 60;
const MAX_ACTIVE = 2;
const DEFAULT_DAILY_LIMIT = 75;

function rateKey(req, onRender) {
  // Render's public ingress overwrites this header. Ignore it on direct connections.
  const edgeIp = onRender && req.get("CF-Connecting-IP");
  const address = ipaddr.process(edgeIp && isIP(edgeIp) ? edgeIp : req.socket.remoteAddress);
  return address.kind() === "ipv6" ? address.parts.slice(0, 4).join(":") : address.toString();
}

function rateLimited(res, seconds, error) {
  return res.set("Retry-After", String(seconds)).status(429).json({ error });
}

function feedbackLimits({ now, onRender, dailyLimit }) {
  let resetAt = 0;
  let attempts = 0;
  let active = 0;
  let day = -1;
  let callsToday = 0;
  const requestsByIp = new Map();

  function admitUpload(req, res, next) {
    const time = now();
    if (time >= resetAt) {
      resetAt = time + MINUTE;
      attempts = 0;
      requestsByIp.clear();
    }

    const key = rateKey(req, onRender);
    const requests = requestsByIp.get(key) ?? 0;
    if (requests >= REQUESTS_PER_IP || attempts >= REQUESTS_PER_SERVER) {
      return rateLimited(res, Math.ceil((resetAt - time) / 1000), "Too many requests. Please wait a moment and try again.");
    }
    if (active >= MAX_ACTIVE) {
      return rateLimited(res, 5, "Resume analysis is busy. Please try again in a few seconds.");
    }

    requestsByIp.set(key, requests + 1);
    attempts++;
    active++;
    const release = () => {
      res.off("close", release);
      res.off("finish", release);
      active--;
    };
    res.once("close", release);
    res.once("finish", release);
    next();
  }

  function reserveAnalysis(res) {
    const time = now();
    const today = Math.floor(time / DAY);
    if (today !== day) {
      day = today;
      callsToday = 0;
    }
    if (callsToday >= dailyLimit) {
      rateLimited(res, Math.ceil(((day + 1) * DAY - time) / 1000), "The daily analysis limit has been reached. Please try again later.");
      return false;
    }
    callsToday++;
    return true;
  }

  return { admitUpload, reserveAnalysis };
}

module.exports = { feedbackLimits, DEFAULT_DAILY_LIMIT };
