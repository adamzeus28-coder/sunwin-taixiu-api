/**
 * SUNWIN — Tài Xỉu API (Cloudflare Worker, 1 file, zero deps, no KV)
 */

const CFG = {
  API_URL: "https://api.azhkthg1.net/id",
  WS_URL: "wss://websocket.azhkthg1.net/websocket",
  SECRET: "kUHH2za4EuRjWGPk",
  BRAND: "sun.win",
  PLATFORM_ID: 4,
  USER: "cdmmsunwjn",
  PASS: "Huykhang@123",
  KEEP: 3000,
  OWNER: "@cskhzeuss9",
  GAME: "SUNWIN",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

const S = () =>
  (globalThis.__TX_V2 ??= {
    ws: null,
    connecting: null,
    token: null,
    tokenAt: 0,
    info: null,
    hist: new Map(), // sid -> { sid, d1, d2, d3 }
    sid: null,
    rmT: 0,
    rmTAt: 0,
    gS: null,
    bets: null,
    connected: false,
    frames: 0,
    lastMsg: 0,
    lastErr: null,
    started: Date.now(),
    polls: 0,
    pendingPred: null, // { phien, du_doan }
    checkedSids: new Set(),
    logsDungSai: [], // [{ phien, du_doan, ket_qua, dung, trang_thai }]
  });

/* ----------------------------- md5 ----------------------------- */
function md5(str) {
  const utf8 = unescape(encodeURIComponent(str));
  const bytes = [];
  for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));

  const msgLen = bytes.length;
  const bitLen = msgLen * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);

  const hi = Math.floor(bitLen / 4294967296);
  const lo = bitLen >>> 0;
  for (let i = 0; i < 4; i++) bytes.push((lo >>> (8 * i)) & 0xff);
  for (let i = 0; i < 4; i++) bytes.push((hi >>> (8 * i)) & 0xff);

  let a0 = 0x67452301,
    b0 = 0xefcdab89,
    c0 = 0x98badcfe,
    d0 = 0x10325476;

  const S_SHIFT = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Array(64)
    .fill(0)
    .map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
  const rotl = (x, c) => ((x << c) | (x >>> (32 - c))) >>> 0;

  for (let off = 0; off < bytes.length; off += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) {
      M[i] =
        bytes[off + i * 4] |
        (bytes[off + i * 4 + 1] << 8) |
        (bytes[off + i * 4 + 2] << 16) |
        (bytes[off + i * 4 + 3] << 24);
    }
    let A = a0,
      B = b0,
      C = c0,
      D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl(F, S_SHIFT[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const hex = (n) =>
    [0, 8, 16, 24]
      .map((s) => ((n >>> s) & 0xff).toString(16).padStart(2, "0"))
      .join("");
  return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}

/* ---------------------------- login ---------------------------- */
async function loginToken(cfg) {
  const ts = String(Date.now());
  const hash = md5(cfg.USER + cfg.PASS + cfg.PLATFORM_ID + ts + cfg.SECRET);
  const body = {
    command: "loginWebHash",
    username: cfg.USER,
    password: cfg.PASS,
    platformId: cfg.PLATFORM_ID,
    advId: "",
    deviceId: "",
    hash,
    brand: cfg.BRAND,
    sessionId: "",
    timestamp: ts,
  };
  const res = await fetch(cfg.API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0",
      Origin: "https://web.sunwin.bike",
    },
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  let json;
  try {
    json = JSON.parse(txt);
  } catch {
    throw new Error("login: bad json " + txt.slice(0, 120));
  }
  const d = json && json.data;
  if (!d || !d.wsToken) {
    throw new Error("login fail: " + JSON.stringify(json).slice(0, 160));
  }
  const s = S();
  s.token = d.wsToken;
  s.tokenAt = Date.now();
  s.info = { signature: d.signature, wsToken: d.wsToken };
  return d;
}

/* --------------------------- classify & ingest ---------------------------- */
const isBao = (d1, d2, d3) => d1 === d2 && d2 === d3;
const totalOf = (d1, d2, d3) => d1 + d2 + d3;
const resultOf = (d1, d2, d3) => {
  const t = totalOf(d1, d2, d3);
  if (isBao(d1, d2, d3)) return "BÃO";
  return t >= 12 ? "TÀI" : "XỈU";
};

function shape(r) {
  const { d1, d2, d3, sid } = r;
  const total = totalOf(d1, d2, d3);
  const res = resultOf(d1, d2, d3);
  return {
    phien: sid,
    xuc_xac: [d1, d2, d3],
    tong: total,
    ket_qua: res,
    tai_xiu: res === "BÃO" ? (total >= 12 ? "TÀI" : "XỈU") : res,
    chan_le: total % 2 === 0 ? "CHẴN" : "LẺ",
    bao: res === "BÃO",
  };
}

function histArr() {
  return [...S().hist.values()].sort((a, b) => a.sid - b.sid);
}

function evaluateRound(s, sid, d1, d2, d3) {
  const shaped = shape({ sid, d1, d2, d3 });
  const actualTX = shaped.tai_xiu; // "TÀI" hoặc "XỈU"
  if (
    s.pendingPred &&
    Number(s.pendingPred.phien) === Number(sid) &&
    !s.checkedSids.has(Number(sid))
  ) {
    s.checkedSids.add(Number(sid));
    const dung = s.pendingPred.du_doan === actualTX;
    s.logsDungSai.push({
      phien: Number(sid),
      du_doan: s.pendingPred.du_doan,
      ket_qua: actualTX,
      dung,
      trang_thai: dung ? "✅" : "❌",
    });
    if (s.logsDungSai.length > 500) s.logsDungSai.shift();
  }
  if (s.pendingPred && Number(s.pendingPred.phien) === Number(sid)) {
    s.pendingPred = null;
  }
}

function ingest(o, keep = CFG.KEEP) {
  const s = S();
  s.frames++;
  s.lastMsg = Date.now();

  if (Array.isArray(o.htr)) {
    for (const r of o.htr) {
      const sid = Number(r.sid);
      const d1 = Number(r.d1);
      const d2 = Number(r.d2);
      const d3 = Number(r.d3);
      if (!sid || !d1 || !d2 || !d3) continue;
      if (!s.hist.has(sid)) {
        s.hist.set(sid, { sid, d1, d2, d3 });
        evaluateRound(s, sid, d1, d2, d3);
      }
    }
    if (s.hist.size > keep) {
      const keys = [...s.hist.keys()].sort((a, b) => a - b);
      for (const k of keys.slice(0, s.hist.size - keep)) s.hist.delete(k);
    }
  }

  if (o.cmd === 1004 && o.d1 && o.d2 && o.d3) {
    const sid = Number(o.sid || s.sid);
    const d1 = Number(o.d1);
    const d2 = Number(o.d2);
    const d3 = Number(o.d3);
    if (sid && !s.hist.has(sid)) {
      s.hist.set(sid, { sid, d1, d2, d3 });
      evaluateRound(s, sid, d1, d2, d3);
    }
  }

  if (o.sid != null) s.sid = Number(o.sid);
  if (o.rmT != null) {
    s.rmT = Number(o.rmT);
    s.rmTAt = Date.now();
  }
  if (o.gS != null) s.gS = o.gS;
  if (o.gi) s.bets = o.gi;

  // Cập nhật dự đoán cho phiên tiếp theo
  const p = predictCompact(cfgGlobal);
  if (p && p.phien_tiep_theo) {
    s.pendingPred = {
      phien: p.phien_tiep_theo,
      du_doan: p.du_doan,
    };
  }
}

/* --------------------------- predict (giữ nguyên thuật toán) --------------------------- */
let cfgGlobal = CFG;

function predict(cfg = CFG) {
  const arr = histArr();
  if (arr.length < 3) return null;
  const s = S();

  const seq = arr.map((r) => shape(r).tai_xiu);
  const last = seq[seq.length - 1];

  let streak = 1;
  for (let i = seq.length - 2; i >= 0 && seq[i] === last; i--) streak++;

  const win = seq.slice(-30);
  let cau = `${streak} tay ${last}`;
  let patternType = "bam";

  let alt = 0;
  for (let i = win.length - 1; i > 0; i--) {
    if (win[i] !== win[i - 1]) alt++;
    else break;
  }

  if (streak >= 3) {
    patternType = "bet";
    cau = `bệt ${last} ${streak} tay`;
  } else if (alt >= 5) {
    patternType = "1-1";
    cau = `cầu 1-1 (so le ${alt} nhịp)`;
  } else if (streak === 2) {
    patternType = "2-2";
    cau = `cầu 2-2 · ${last} 2 tay`;
  } else {
    patternType = "bam";
    cau = `${streak} tay ${last}`;
  }

  const du_doan = streak >= 3 ? (last === "TÀI" ? "XỈU" : "TÀI") : last;

  const freq = seq.slice(-100).filter((x) => x === last).length / Math.min(100, seq.length);
  let conf = 51 + Math.min(streak, 6) * 1.8;
  conf += Math.abs(freq - 0.5) * 12;
  if (patternType === "1-1") conf += 3;
  conf = Math.min(66, Math.max(50, conf));

  return {
    owner: cfg.OWNER,
    game: cfg.GAME,
    ok: true,
    phien_tiep_theo: arr[arr.length - 1].sid + 1,
    du_doan,
    do_tin_cay: Math.round(conf),
    cau_: cau,
    phien_hien_tai: s.sid || arr[arr.length - 1].sid + 1,
  };
}

function predictCompact(cfg = CFG) {
  return predict(cfg);
}

/* ---------------------------- socket --------------------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(cfg) {
  cfgGlobal = cfg;
  const s = S();

  if (!s.token || Date.now() - s.tokenAt > 9 * 60 * 1000) {
    await loginToken(cfg);
  }

  const url = `${cfg.WS_URL}?token=${s.token}`;
  const ws = new WebSocket(url);
  s.ws = ws;

  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error("ws open timeout")), 9000);
    ws.addEventListener("open", () => {
      clearTimeout(to);
      resolve();
    });
    ws.addEventListener("error", (e) => {
      clearTimeout(to);
      reject(new Error("ws error: " + (e?.message || "unknown")));
    });
  });

  s.connected = true;
  s.lastErr = null;

  try {
    ws.send(
      JSON.stringify([
        1,
        "MiniGame",
        cfg.USER,
        cfg.PASS,
        { info: s.info, signature: s.info?.signature, pid: 4 },
      ])
    );
  } catch (e) {
    s.lastErr = "send login: " + (e?.message || e);
  }

  const ask = () => {
    try {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify([6, "MiniGame", "taixiuPlugin", { cmd: 1005 }]));
        s.polls++;
      }
    } catch {}
  };
  setTimeout(ask, 700);
  const iv = setInterval(ask, 4000);

  ws.addEventListener("message", (ev) => {
    let j;
    try {
      j = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
    } catch {
      return;
    }
    const o = j && j[1];
    if (o && typeof o === "object") ingest(o, cfg.KEEP);
  });

  const dead = () => {
    s.connected = false;
    try {
      clearInterval(iv);
    } catch {}
    setTimeout(() => {
      connect(cfg).catch((e) => {
        S().lastErr = "reconnect: " + (e?.message || e);
      });
    }, 3000);
  };
  ws.addEventListener("close", dead);
  ws.addEventListener("error", () => {
    S().lastErr = "ws runtime error";
  });

  return true;
}

async function ensureConnected(cfg) {
  cfgGlobal = cfg;
  const s = S();
  if (s.ws && s.connected && s.ws.readyState === 1) {
    // Gửi lệnh xin dữ liệu mới nếu gọi endpoint realtime
    try {
      s.ws.send(JSON.stringify([6, "MiniGame", "taixiuPlugin", { cmd: 1005 }]));
      s.polls++;
    } catch {}
    return true;
  }
  if (s.connecting) return s.connecting;
  s.connecting = connect(cfg)
    .catch((e) => {
      s.lastErr = String(e?.message || e);
      return false;
    })
    .finally(() => {
      s.connecting = null;
    });
  return s.connecting;
}

function remainSec(s) {
  if (!s.rmT || !s.rmTAt) return Math.max(0, Math.round((s.rmT || 0) / 1000));
  const left = s.rmT - (Date.now() - s.rmTAt);
  return Math.max(0, Math.round(left / 1000));
}

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj, null, 2), { status, headers: CORS });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    const cfg = {
      ...CFG,
      USER: (env && env.TX_USER) || url.searchParams.get("user") || CFG.USER,
      PASS: (env && env.TX_PASS) || url.searchParams.get("pass") || CFG.PASS,
      BRAND: (env && env.TX_BRAND) || CFG.BRAND,
      PLATFORM_ID: Number((env && env.TX_PID) || CFG.PLATFORM_ID),
      KEEP: Math.max(100, Number((env && env.TX_KEEP) || CFG.KEEP)),
      OWNER: (env && env.TX_OWNER) || CFG.OWNER,
      GAME: (env && env.TX_GAME) || CFG.GAME,
    };
    cfgGlobal = cfg;

    const qt = url.searchParams.get("token");
    if (qt) {
      const s = S();
      s.token = qt;
      s.tokenAt = Date.now();
      s.info = { signature: "", wsToken: qt };
    }

    if (pathname === "/") {
      return json({
        owner: cfg.OWNER,
        game: cfg.GAME,
        ok: true,
        endpoints: ["/predict", "/history", "/thongkedungsai"],
      });
    }

    const s = S();
    await ensureConnected(cfg);

    if (s.hist.size === 0) {
      const t0 = Date.now();
      while (s.hist.size === 0 && Date.now() - t0 < 7000) {
        await sleep(250);
      }
    } else if (pathname === "/history") {
      // Đợi nhẹ ~600ms để socket kịp nhận gói mới nhất cho /history realtime
      await sleep(600);
    }

    if (pathname === "/predict") {
      const p = predictCompact(cfg);
      if (!p) {
        return json(
          {
            owner: cfg.OWNER,
            game: cfg.GAME,
            ok: false,
            error: "chưa đủ dữ liệu, thử lại sau 2-3s",
          },
          503
        );
      }
      return json(p);
    }

    if (pathname === "/history") {
      const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get("limit") || 50)));
      const arr = histArr().slice(-limit).map(shape);
      return json({
        owner: cfg.OWNER,
        game: cfg.GAME,
        ok: true,
        realtime: true,
        cap_nhat_luc: new Date().toISOString(),
        phien_hien_tai: s.sid,
        giay_con_lai: remainSec(s),
        tong_ky: arr.length,
        history: arr,
      });
    }

    if (pathname === "/thongkedungsai") {
      const list = s.logsDungSai.map((item, idx) => ({
        "#": idx + 1,
        phien: item.phien,
        du_doan: item.du_doan,
        ket_qua: item.ket_qua,
        trang_thai: item.trang_thai,
      }));
      const win = s.logsDungSai.filter((x) => x.dung).length;
      const loss = s.logsDungSai.filter((x) => !x.dung).length;

      return json({
        owner: cfg.OWNER,
        game: cfg.GAME,
        ok: true,
        win,
        loss,
        data: list,
      });
    }

    return json(
      {
        owner: cfg.OWNER,
        game: cfg.GAME,
        ok: false,
        error: "not found",
      },
      404
    );
  },
};
