#!/usr/bin/env node
/**
 * UDP 47387 → POST /api/telemetry
 * Pair with plugin/mxb_force_studio.dlo on the MX Bikes PC.
 * Ring queue + up to two in-flight POSTs so bursts are forwarded in order.
 */
import dgram from "node:dgram";

const url = process.env.MXB_URL ?? "http://127.0.0.1:43187/api/telemetry";
const port = Number(process.env.MXB_UDP_PORT ?? 47387);
const QUEUE_CAP = Math.max(8, Number(process.env.MXB_UDP_QUEUE ?? 64));
const MAX_IN_FLIGHT = Math.max(1, Number(process.env.MXB_UDP_PARALLEL ?? 2));

const socket = dgram.createSocket("udp4");
let lastError = 0;
let packets = 0;
let forwarded = 0;
let dropped = 0;
let seq = 0;
const queue = [];
let inFlight = 0;

socket.on("error", (err) => {
  console.error("UDP socket error:", err.message);
});

function stampPayload(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
  const repaired = text.replace(/(?<![A-Za-z0-9_])-?(?:nan|NaN|Infinity|Inf)(?![A-Za-z0-9_])/g, "0");
  seq += 1;
  try {
    const obj = JSON.parse(repaired);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      obj.seq = seq;
      return JSON.stringify(obj);
    }
  } catch {
    /* keep repaired text */
  }
  return repaired;
}

async function postOne(body) {
  inFlight += 1;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!response.ok && Date.now() - lastError > 4000) {
      lastError = Date.now();
      console.error(`POST ${url} → ${response.status}`);
    }
    forwarded += 1;
  } catch (err) {
    if (Date.now() - lastError > 4000) {
      lastError = Date.now();
      console.error(err instanceof Error ? err.message : err);
    }
  } finally {
    inFlight -= 1;
    void pump();
  }
}

function pump() {
  while (inFlight < MAX_IN_FLIGHT && queue.length > 0) {
    const next = queue.shift();
    void postOne(next);
  }
}

socket.on("message", (msg) => {
  packets += 1;
  if (queue.length >= QUEUE_CAP) {
    queue.shift();
    dropped += 1;
  }
  queue.push(stampPayload(msg));
  void pump();
});

socket.bind({ port, address: "127.0.0.1", exclusive: true }, () => {
  console.log(`MX Bikes Force Studio bridge`);
  console.log(`UDP 127.0.0.1:${port} → ${url} (queue ${QUEUE_CAP}, parallel ${MAX_IN_FLIGHT})`);
  console.log(`Waiting for mxb_force_studio.dlo …`);
});

setInterval(() => {
  if (packets > 0 || dropped > 0 || forwarded > 0 || queue.length > 0) {
    console.log(
      `${packets} udp, ${forwarded} forwarded, ${dropped} dropped, ${queue.length} queued, seq ${seq}`,
    );
    packets = 0;
    forwarded = 0;
    dropped = 0;
  }
}, 5000);
