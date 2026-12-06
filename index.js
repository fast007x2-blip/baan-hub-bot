// Baan Hub Discord Bot - 24/7 Member Counter, Welcome, Honeypot, Booster System & VM Obfuscator
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const crypto = require('crypto');
const { ensureObfuscatorReady } = require('./setup-obfuscator');

const OBF_SECRET = (process.env.OBF_SECRET || "BaanHubAdmin2026!Secure").trim();
ensureObfuscatorReady().catch(e => console.warn('[Setup] Init warning:', e.message));

function resolveBinary(localRelPath, fallbackCmd) {
    const full = path.join(__dirname, localRelPath);
    return fs.existsSync(full) ? full : fallbackCmd;
}

function runExecFile(bin, args, opts = {}) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { maxBuffer: 50 * 1024 * 1024, timeout: 55000, ...opts }, (err, stdout, stderr) => {
            if (err) return reject(new Error((stderr || stdout || err.message || "").slice(0, 500)));
            resolve({ stdout, stderr });
        });
    });
}

function wrapLargeLuauWithRC4(cleanCode) {
    const keyBytes = crypto.randomBytes(32);
    const dataBytes = Buffer.from(cleanCode, 'utf8');
    const S = new Uint8Array(256);
    for (let i = 0; i < 256; i++) S[i] = i;
    let j = 0;
    for (let i = 0; i < 256; i++) {
        j = (j + S[i] + keyBytes[i % keyBytes.length]) & 255;
        const t = S[i]; S[i] = S[j]; S[j] = t;
    }
    let i = 0; j = 0;
    const enc = Buffer.alloc(dataBytes.length);
    for (let p = 0; p < dataBytes.length; p++) {
        i = (i + 1) & 255;
        j = (j + S[i]) & 255;
        const t = S[i]; S[i] = S[j]; S[j] = t;
        enc[p] = dataBytes[p] ^ S[(S[i] + S[j]) & 255];
    }
    const b64Payload = enc.toString('base64');
    const keyNums = Array.from(keyBytes).join(',');
    const v = () => '_' + crypto.randomBytes(3).toString('hex');
    const vS = v(), vK = v(), vD = v(), vB = v(), vR = v(), vF = v(), vC = v();
    return `return(function(...)local ${vC}=true;pcall(function()if isfunctionhooked and isfunctionhooked(loadstring)then ${vC}=false end end);if not ${vC} then return end;local ${vK}={${keyNums}};local ${vB}="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";local function ${vD}(s)local t={};for n=1,64 do t[string.byte(${vB},n)]=n-1 end;local o,idx={},1;local len=#s;for p=1,len,4 do local a,b,c,d=t[string.byte(s,p)]or 0,t[string.byte(s,p+1)]or 0,t[string.byte(s,p+2)],t[string.byte(s,p+3)];local n=a*262144+b*4096+(c or 0)*64+(d or 0);o[idx]=bit32.rshift(n,16)%256;idx=idx+1;if c then o[idx]=bit32.rshift(n,8)%256;idx=idx+1 end;if d then o[idx]=n%256;idx=idx+1 end end;return o end;local ${vS}={};for x=0,255 do ${vS}[x]=x end;local y=0;local kl=#${vK};for x=0,255 do y=(y+${vS}[x]+${vK}[(x%kl)+1])%256;${vS}[x],${vS}[y]=${vS}[y],${vS}[x]end;local raw=${vD}("${b64Payload}");local x,out=0,{};y=0;for p=1,#raw do x=(x+1)%256;y=(y+${vS}[x])%256;${vS}[x],${vS}[y]=${vS}[y],${vS}[x];out[p]=string.char(bit32.bxor(raw[p],${vS}[(${vS}[x]+${vS}[y])%256]))end;local ${vR}=table.concat(out);raw=nil;out=nil;local ${vF}=loadstring(${vR});${vR}=nil;if ${vF} then return ${vF}(...)end end)(...)`;
}

async function obfuscateLuauCode(sourceCode) {
    await ensureObfuscatorReady();
    const startMs = Date.now();
    const jobId = crypto.randomBytes(6).toString('hex');
    const tmpDir = os.tmpdir();
    const rawFile = path.join(tmpDir, `bh_raw_${jobId}.luau`);
    const strippedFile = path.join(tmpDir, `bh_strip_${jobId}.luau`);
    const outFile = path.join(tmpDir, `bh_obf_${jobId}.luau`);
    const obfDir = path.join(__dirname, 'obfuscator');
    const promDir = path.join(obfDir, 'Prometheus');
    const darkluaBin = resolveBinary('obfuscator/bin/darklua', 'darklua');
    const luaBin = resolveBinary('obfuscator/bin/lua5.1', 'lua5.1');

    try {
        fs.writeFileSync(rawFile, sourceCode, 'utf8');
        let inputForProm = rawFile;
        try {
            await runExecFile(darkluaBin, ['process', '--config', path.join(obfDir, 'darklua.json'), rawFile, strippedFile]);
            if (fs.existsSync(strippedFile)) inputForProm = strippedFile;
        } catch (darkluaErr) {
            console.warn('[Obfuscator] Darklua fallback:', darkluaErr.message);
        }

        // Large files (>200KB, e.g. 1MB+ standalone bundles): use Darklua strip + Self-Decrypting RC4 Base64 Wrapper (<1s, zero OOM on Render 512MB)
        if (sourceCode.length > 200000) {
            const strippedCode = fs.readFileSync(inputForProm, 'utf8');
            const wrappedCode = wrapLargeLuauWithRC4(strippedCode);
            return {
                success: true,
                code: wrappedCode,
                mode: 'darklua-rc4-large',
                elapsedMs: Date.now() - startMs,
                sizeBytes: Buffer.byteLength(wrappedCode, 'utf8')
            };
        }

        const configName = sourceCode.length > 20000 ? 'baan-fast-config.lua' : 'baan-vm-config.lua';
        await runExecFile(luaBin, [
            'cli.lua',
            '--config', path.join(obfDir, configName),
            '--LuaU',
            '--nocolors',
            '--out', outFile,
            inputForProm
        ], {
            cwd: promDir,
            env: { ...process.env, LUA_PATH: `${promDir}/src/?.lua;${promDir}/?.lua;;` }
        });

        if (!fs.existsSync(outFile)) throw new Error('Prometheus did not produce output file');
        const obfuscatedCode = fs.readFileSync(outFile, 'utf8');
        return {
            success: true,
            code: obfuscatedCode,
            mode: configName,
            elapsedMs: Date.now() - startMs,
            sizeBytes: Buffer.byteLength(obfuscatedCode, 'utf8')
        };
    } finally {
        for (const f of [rawFile, strippedFile, outFile]) {
            try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
        }
    }
}

let WSClient;
if (typeof globalThis.WebSocket !== 'undefined') {
    WSClient = globalThis.WebSocket;
} else {
    try {
        WSClient = require('ws');
    } catch (wsLoadError) {
        console.error('[FATAL] WebSocket library not found:', wsLoadError.message);
    }
}

const rawToken = process.env.BAAN_BOT_TOKEN || "";
const TOKEN = String(rawToken).trim().replace(/[\r\n]/g, '').replace(/^["']|["']$/g, '').replace(/^Bot\s+/i, '');
const GUILD_ID = process.env.GUILD_ID || "1541653103982419988";
const HONEY_CHANNEL_ID = process.env.HONEY_CHANNEL_ID || "1544393321420558489";
const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID || "1544393317179981854";
const BAN_LOGS_CHANNEL_ID = process.env.BAN_LOGS_CHANNEL_ID || "1549553360099737712";
const NEW_GAME_CHANNEL_ID = process.env.NEW_GAME_CHANNEL_ID || "1545031053742448700";
const ONLINE_ID = process.env.ONLINE_CHANNEL_ID || "1544396402958925937";
const HUMANS_ID = process.env.HUMANS_CHANNEL_ID || "1544396405257412659";
const BOOSTS_ID = process.env.BOOSTS_CHANNEL_ID || "1551327027339075656";
const BOOSTER_LOUNGE_ID = process.env.BOOSTER_LOUNGE_ID || "1551327029008273608";
const CHANGELOG_CHANNEL_ID = process.env.CHANGELOG_CHANNEL_ID || "1544393338122141746";
const KEY_LOGS_CHANNEL_ID = process.env.KEY_LOGS_CHANNEL_ID || "1551366828087975998";
const PORT = process.env.PORT || 3000;

if (!TOKEN) {
    console.error("[FATAL] Missing BAAN_BOT_TOKEN environment variable!");
    process.exit(1);
}

let botUserId = null;
let heartbeatTimer = null;
let lastSequence = null;
let gatewaySocket = null;
let lastUpdate = 0;
let lastMemberCount = 0;
let gatewayState = 'init';
let lastGatewayCloseCode = null;
let lastGatewayErrorMsg = null;

function fmt(n) {
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 1 : 2).replace(/\.0+$/, '') + 'K';
    return String(n);
}

async function purgeKeyLogsAnnouncement() {
    try {
        const fetchEndpoint = `https://discord.com/api/v10/channels/${KEY_LOGS_CHANNEL_ID}/messages?limit=25`;
        const listResponse = await fetch(fetchEndpoint, {
            headers: { Authorization: `Bot ${TOKEN}` }
        });
        if (!listResponse.ok) return { success: false, status: listResponse.status };
        const messageList = await listResponse.json();
        const removedIdentifiers = [];
        for (const messageEntry of messageList) {
            const hasUpdateMarker = (messageEntry.content && messageEntry.content.includes("@here")) ||
                (messageEntry.embeds && messageEntry.embeds.some(emb => emb.title && emb.title.includes("100 Days At Sea")));
            if (hasUpdateMarker) {
                const deleteResponse = await fetch(`https://discord.com/api/v10/channels/${KEY_LOGS_CHANNEL_ID}/messages/${messageEntry.id}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bot ${TOKEN}` }
                });
                if (deleteResponse.ok || deleteResponse.status === 204) {
                    removedIdentifiers.push(messageEntry.id);
                }
            }
        }
        return { success: true, count: removedIdentifiers.length, removedIdentifiers };
    } catch (purgeError) {
        return { success: false, errorMessage: purgeError.message };
    }
}

async function postChangelogAnnouncement(destinationChannel = CHANGELOG_CHANNEL_ID) {
    const announcementBody = {
        content: "@here",
        embeds: [{
            title: "Update - 100 Days At Sea (Speed & Rate Fix)",
            description: "Changelog & Improvements\n[+] Adjusted Pearl Purchase Target to 999 Doubloons (Game Rate Fix)\n[+] Instant Remote Pearl Buy (No need to wait for Merchant Boat to spawn)\n[+] Added Smart Chest Tier Priority (Opens Treasure, Limited & Pirate Chests first)\n[+] Massively Boosted Farming Speed (Reduced delays down to 0.04s)\n[+] Increased Chest Gathering Batch to 25\n[+] 24/7 Fast Farming Loop (Bypasses Night/Raid interruptions for max speed)",
            color: 3447003,
            image: {
                url: "https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/100-days-at-sea-cover.png"
            },
            footer: {
                text: "Baan Hub • 100 Days At Sea • Prefix: $"
            }
        }],
        components: [{
            type: 1,
            components: [
                {
                    type: 2,
                    style: 5,
                    label: "Get Script",
                    url: "https://baanhub-auth.forgepanel-fast007x2.workers.dev/get-key?service=100-days-at-sea"
                },
                {
                    type: 2,
                    style: 5,
                    label: "Website",
                    url: "https://baanhub-auth.forgepanel-fast007x2.workers.dev/"
                }
            ]
        }]
    };

    const broadcastResponse = await fetch(`https://discord.com/api/v10/channels/${destinationChannel}/messages`, {
        method: 'POST',
        headers: {
            Authorization: `Bot ${TOKEN}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(announcementBody)
    });

    const parsedJson = await broadcastResponse.json();
    return { ok: broadcastResponse.ok, status: broadcastResponse.status, parsedJson };
}

// 1. Health-Check Web Server & Booster Verification API
const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);

    if (requestUrl.pathname === '/api/check-booster') {
        const discordId = requestUrl.searchParams.get('id');
        if (!discordId) {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ error: 'Missing id query parameter' }));
        }
        try {
            const memberResponse = await fetch(`https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}`, {
                headers: { Authorization: `Bot ${TOKEN}` }
            });
            if (!memberResponse.ok) {
                response.writeHead(404, { 'Content-Type': 'application/json' });
                return response.end(JSON.stringify({ isBooster: false, error: 'Member not found' }));
            }
            const memberData = await memberResponse.json();
            const isBooster = memberData.premium_since !== null;
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({
                isBooster,
                premiumSince: memberData.premium_since,
                username: memberData.user?.username
            }));
        } catch (fetchError) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ error: fetchError.message }));
        }
    }

    if (requestUrl.pathname === '/api/broadcast-new-game' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const channelId = (parsed.channelId || NEW_GAME_CHANNEL_ID).trim();
            const payload = parsed.payload;
            const imageData = parsed.imageData || null;
            const fileName = parsed.fileName || 'new-game-banner.png';

            let discordReply;
            if (imageData && imageData.startsWith('data:image/')) {
                const mimeMatch = imageData.match(/^data:([^;]+);base64,(.+)$/);
                if (!mimeMatch) {
                    response.writeHead(400, { 'Content-Type': 'application/json' });
                    return response.end(JSON.stringify({ success: false, error: 'Invalid image data' }));
                }
                const mimeType = mimeMatch[1];
                const fileBuf = Buffer.from(mimeMatch[2], 'base64');
                const formData = new FormData();
                formData.append('payload_json', JSON.stringify(payload));
                formData.append('files[0]', new Blob([fileBuf], { type: mimeType }), fileName);

                discordReply = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
                    method: 'POST',
                    headers: { Authorization: `Bot ${TOKEN}` },
                    body: formData
                });
            } else {
                discordReply = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bot ${TOKEN}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });
            }

            if (!discordReply.ok) {
                const errTxt = await discordReply.text();
                response.writeHead(502, { 'Content-Type': 'application/json' });
                return response.end(JSON.stringify({ success: false, error: `Discord HTTP ${discordReply.status}: ${errTxt}` }));
            }
            const replyData = await discordReply.json();
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: true, messageId: replyData.id, channelId: replyData.channel_id }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/obfuscate' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const rawBody = Buffer.concat(chunks).toString('utf8');
            const parsed = JSON.parse(rawBody || '{}');
            const sourceCode = String(parsed.code || '');
            if (!sourceCode.trim()) {
                response.writeHead(400, { 'Content-Type': 'application/json' });
                return response.end(JSON.stringify({ success: false, error: 'Empty code' }));
            }
            const result = await obfuscateLuauCode(sourceCode);
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify(result));
        } catch (obfError) {
            console.error('[Obfuscator] Error:', obfError.message);
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: obfError.message }));
        }
    }

    if (requestUrl.pathname === '/api/setup-discord-polish' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const report = await setupDiscordPolish();
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: true, report }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/setup-promo-channel' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const report = await setupPromoChannel();
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: true, report }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/update-bot-profile' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const avatarBuf = fs.readFileSync(path.join(__dirname, 'assets', 'baan-hub-studio-avatar.jpg'));
            const bannerBuf = fs.readFileSync(path.join(__dirname, 'assets', 'baan-hub-studio-banner.jpg'));
            const patchRes = await discordApi('PATCH', '/users/@me', {
                avatar: `data:image/jpeg;base64,${avatarBuf.toString('base64')}`,
                banner: `data:image/jpeg;base64,${bannerBuf.toString('base64')}`
            });
            response.writeHead(patchRes.ok ? 200 : 502, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({
                success: patchRes.ok,
                status: patchRes.status,
                avatar: patchRes.data?.avatar,
                banner: patchRes.data?.banner,
                error: patchRes.ok ? undefined : patchRes.data
            }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/invite') {
        try {
            const listRes = await discordApi('GET', `/channels/${WELCOME_CHANNEL_ID}/invites`);
            if (listRes.ok && Array.isArray(listRes.data)) {
                const perm = listRes.data.find(inv => inv.max_age === 0 && inv.max_uses === 0);
                if (perm && perm.code) {
                    response.writeHead(200, { 'Content-Type': 'application/json' });
                    return response.end(JSON.stringify({ success: true, url: `https://discord.gg/${perm.code}` }));
                }
            }
            const createRes = await discordApi('POST', `/channels/${WELCOME_CHANNEL_ID}/invites`, { max_age: 0, max_uses: 0, unique: false });
            if (createRes.ok && createRes.data && createRes.data.code) {
                response.writeHead(200, { 'Content-Type': 'application/json' });
                return response.end(JSON.stringify({ success: true, url: `https://discord.gg/${createRes.data.code}` }));
            }
            response.writeHead(502, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: createRes.data }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/sync-panels' && request.method === 'POST') {
        const providedSecret = (request.headers['x-obf-secret'] || '').trim();
        if (!providedSecret || providedSecret !== OBF_SECRET) {
            response.writeHead(401, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        try {
            const report = await syncLivePanels();
            response.writeHead(200, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: true, report }));
        } catch (err) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
            return response.end(JSON.stringify({ success: false, error: err.message }));
        }
    }

    if (requestUrl.pathname === '/api/sync-changelog') {
        const purgeReport = await purgeKeyLogsAnnouncement();
        const postReport = await postChangelogAnnouncement(CHANGELOG_CHANNEL_ID);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        return response.end(JSON.stringify({
            status: 'ok',
            purgedFromKeyLogs: purgeReport,
            postedToChangelogs: postReport
        }));
    }

    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
        status: 'online',
        botConnected: botUserId !== null,
        botUser: botUserId,
        gatewayState,
        lastGatewayCloseCode,
        lastGatewayErrorMsg,
        nodeVersion: process.version,
        lastUpdate: lastUpdate ? new Date(lastUpdate).toISOString() : 'pending',
        timestamp: new Date().toISOString()
    }));
});

server.listen(PORT, () => {
    console.log(`[HTTP] Cloud Health Server running on port ${PORT}`);
});

// 2. Member & Boost Counter Loop
async function updateMemberCounts() {
    try {
        const guildResponse = await fetch(`https://discord.com/api/v10/guilds/${GUILD_ID}?with_counts=true`, {
            headers: { Authorization: `Bot ${TOKEN}` }
        });
        if (!guildResponse.ok) {
            console.log("[Counter] Guild fetch failed:", guildResponse.status);
            return;
        }
        const guildData = await guildResponse.json();
        const online = guildData.approximate_presence_count ?? guildData.approximate_member_count ?? 0;
        const humans = guildData.approximate_member_count ?? 0;
        const boosts = guildData.premium_subscription_count ?? 0;
        lastMemberCount = humans;

        const channelUpdates = [
            [ONLINE_ID, `🟢・Online: ${fmt(online)}`],
            [HUMANS_ID, `👥・Humans: ${fmt(humans)}`],
            [BOOSTS_ID, `💎・Boosts: ${fmt(boosts)}`]
        ];

        for (const [channelId, channelName] of channelUpdates) {
            const patchResponse = await fetch(`https://discord.com/api/v10/channels/${channelId}`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bot ${TOKEN}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ name: channelName })
            });
            if (patchResponse.ok) {
                console.log(`[Counter] Updated: ${channelName}`);
            } else {
                console.log(`[Counter] Patch failed for ${channelId}: ${patchResponse.status}`);
            }
            await new Promise(resolveTimeout => setTimeout(resolveTimeout, 2000));
        }
        lastUpdate = Date.now();
    } catch (counterError) {
        console.error("[Counter] Error:", counterError.message);
    }
}

// 3. Welcome Message System
const welcomedUsers = new Set();

const STUDIO_BANNER_URL = 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub-bot/main/assets/baan-hub-studio-banner.jpg';
const STUDIO_AVATAR_URL = 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub-bot/main/assets/baan-hub-studio-avatar.jpg';
let getScriptsChannelId = process.env.GET_SCRIPTS_CHANNEL_ID || null;

async function sendWelcomeMessage(user) {
    if (!user || user.bot) return;
    if (welcomedUsers.has(user.id)) return;
    welcomedUsers.add(user.id);
    setTimeout(() => welcomedUsers.delete(user.id), 60000);

    console.log(`[Welcome] Sending welcome card for: ${user.username} (${user.id})`);

    const targetScriptsId = getScriptsChannelId || NEW_GAME_CHANNEL_ID;
    const avatarUrl = user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
        : STUDIO_AVATAR_URL;

    const embed = {
        title: '🎉 Welcome to Baan Hub Studio!',
        description: `Hey <@${user.id}>, welcome to the **Baan Hub** community! 🏠✨\n\n⚡ **Quick Start**:\n• Grab free scripts for all supported games in <#${targetScriptsId}>\n• Read the server rules in <#1544393333974245518>\n• Check the latest updates & news in <#1544393338122141746>\n• Hang out and chat with everyone in <#1546462933603590184>\n\nEnjoy smooth, safe farming and have fun! 🚀`,
        color: 0x00f2fe,
        thumbnail: { url: avatarUrl },
        image: { url: STUDIO_BANNER_URL },
        footer: { text: `Baan Hub Studio • Official Community${lastMemberCount ? ' • Member #' + lastMemberCount : ''}` },
        timestamp: new Date().toISOString()
    };

    const components = [{
        type: 1,
        components: [
            { type: 2, style: 5, label: '⚡ Get Scripts', url: `https://discord.com/channels/${GUILD_ID}/${targetScriptsId}` },
            { type: 2, style: 5, label: '🔑 Get Free Key', url: 'https://work.ink/2Tq7/baanhub-key' }
        ]
    }];

    try {
        const welcomeResponse = await fetch(`https://discord.com/api/v10/channels/${WELCOME_CHANNEL_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                content: `👋 Welcome <@${user.id}> to **Baan Hub Studio**!`,
                embeds: [embed],
                components
            })
        });
        console.log(welcomeResponse.ok ? `✅ Welcome card sent for ${user.username}` : `❌ Welcome failed: ${welcomeResponse.status}`);
    } catch (welcomeError) {
        console.error("Welcome error:", welcomeError.message);
    }
}

// 3.5. Booster Announcement System
const announcedBoosts = new Set();

async function sendBoostAnnouncement(user) {
    if (!user || announcedBoosts.has(user.id)) return;
    announcedBoosts.add(user.id);
    setTimeout(() => announcedBoosts.delete(user.id), 600000);

    console.log(`[Boost] New server boost by: ${user.username} (${user.id})`);

    const avatarUrl = user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
        : 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/baan-hub-logo.png';

    const embed = {
        title: '💎 SERVER BOOSTER! มีผู้สนับสนุนเซิร์ฟเวอร์ใหม่',
        description: `ขอขอบคุณ <@${user.id}> ที่ช่วย Boost ให้กับ **Baan Hub** 🏠✨\n\n⭐ **สิทธิพิเศษสำหรับ Booster**:\n• รับสิทธิ์เข้าถึงสคริปต์ VIP พิเศษเฉพาะผู้บูสต์\n• รับยศ Server Booster สีนีออนสุดเท่\n• ส่งลิงก์สคริปต์ลับสำหรับ Booster ให้ทันที!`,
        color: 16007918,
        thumbnail: { url: avatarUrl },
        image: { url: STUDIO_BANNER_URL },
        footer: { text: 'Baan Hub • Exclusive Booster Club' },
        timestamp: new Date().toISOString()
    };

    try {
        await fetch(`https://discord.com/api/v10/channels/${BOOSTER_LOUNGE_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                content: `🎉 ขอขอบคุณ <@${user.id}> ผู้สนับสนุน Server Booster รายล่าสุด! 💎`,
                embeds: [embed]
            })
        });
        console.log(`✅ Boost announcement sent for ${user.username}`);
    } catch (boostError) {
        console.error("Boost announcement error:", boostError.message);
    }
}

// 4. Honeypot Ban System
async function deleteSpamMessage(channelId, messageId) {
    try {
        const delResponse = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bot ${TOKEN}`, 'X-Audit-Log-Reason': 'Baan Hub Honeypot: Sent message in #honey' }
        });
        if (delResponse.ok) console.log(`✅ Deleted spam message: ${messageId}`);
    } catch (delError) {
        console.error("Delete error:", delError.message);
    }
}

async function banSpammer(guildId, authorId) {
    try {
        const banResponse = await fetch(`https://discord.com/api/v10/guilds/${guildId}/bans/${authorId}`, {
            method: 'PUT',
            headers: {
                Authorization: `Bot ${TOKEN}`,
                'Content-Type': 'application/json',
                'X-Audit-Log-Reason': 'Baan Hub Honeypot: Sent message in #honey'
            },
            body: JSON.stringify({ delete_message_seconds: 604800 })
        });
        if (banResponse.ok) {
            console.log(`🔨 BANNED spammer: ${authorId}`);
            return true;
        }
        console.log(`❌ Ban failed: ${banResponse.status}`);
        return false;
    } catch (banError) {
        console.error("Ban error:", banError.message);
        return false;
    }
}

async function sendBanLog(author, spamContent, banSuccess) {
    const banLogEmbed = {
        title: '🚨 Honeypot Trap: Spammer Banned!',
        description: `ตรวจพบและจัดการแบนผู้ใช้ที่ส่งข้อความในห้อง <#${HONEY_CHANNEL_ID}> เรียบร้อยแล้ว`,
        color: 15548997,
        thumbnail: {
            url: author.avatar
                ? `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.png?size=128`
                : 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/baan-hub-logo.png'
        },
        fields: [
            { name: '👤 ผู้ใช้ (User)', value: `<@${author.id}> (\`${author.username}#${author.discriminator || '0'}\`)`, inline: true },
            { name: '🆔 User ID', value: `\`${author.id}\``, inline: true },
            { name: '🔨 สถานะการแบน', value: banSuccess ? '✅ สำเร็จ (Purged 7 Days)' : '⚠️ ข้อผิดพลาด', inline: true },
            { name: '💬 ข้อความที่สแปม', value: '```\n' + spamContent.substring(0, 950) + '\n```', inline: false }
        ],
        footer: { text: 'Baan Hub Anti-Spam Security System' },
        timestamp: new Date().toISOString()
    };

    try {
        await fetch(`https://discord.com/api/v10/channels/${BAN_LOGS_CHANNEL_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ embeds: [banLogEmbed] })
        });
        console.log(`📋 Log sent to #ban-logs`);
    } catch (logError) {
        console.error("Ban log error:", logError.message);
    }
}

async function handleHoneypot(msg) {
    const author = msg.author;
    if (!author || author.id === botUserId || author.bot) return;

    console.log(`\n🚨 [HONEYPOT] User: ${author.username} (${author.id})`);
    const spamContent = msg.content || (msg.attachments?.length > 0 ? "[File/Image]" : "[Embed/Empty]");

    await deleteSpamMessage(msg.channel_id, msg.id);
    const banSuccess = await banSpammer(msg.guild_id, author.id);
    await sendBanLog(author, spamContent, banSuccess);
}

// 5. Discord Gateway WebSocket
function handleGatewayHello(helloDetails) {
    gatewayState = 'hello_received';
    const heartbeatInterval = helloDetails.heartbeat_interval;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
        if (gatewaySocket && (gatewaySocket.readyState === 1 || gatewaySocket.readyState === 'OPEN')) {
            gatewaySocket.send(JSON.stringify({ op: 1, d: lastSequence }));
        }
    }, heartbeatInterval);

    gatewaySocket.send(JSON.stringify({
        op: 2,
        d: {
            token: TOKEN,
            intents: 513, // GUILDS(1) + GUILD_MESSAGES(512)
            properties: { os: "linux", browser: "baan-hub-bot", device: "baan-hub-bot" }
        }
    }));
}

async function handleGatewayDispatch(eventName, eventDetails) {
    if (eventName === "READY") {
        botUserId = eventDetails.user.id;
        gatewayState = 'ready';
        console.log(`========================================`);
        console.log(`🤖 Baan Hub Bot ONLINE: ${eventDetails.user.username} (${botUserId})`);
        console.log(`🍯 Honeypot: ${HONEY_CHANNEL_ID}`);
        console.log(`🎉 Welcome: ${WELCOME_CHANNEL_ID}`);
        console.log(`🔨 Ban logs: ${BAN_LOGS_CHANNEL_ID}`);
        console.log(`💎 Booster lounge: ${BOOSTER_LOUNGE_ID}`);
        console.log(`========================================`);
        return;
    }

    if (eventName === "MESSAGE_CREATE") {
        const incomingText = (eventDetails.content || "").trim();
        if (incomingText.startsWith("$")) {
            const commandTokens = incomingText.slice(1).trim().split(/\s+/);
            const primaryCommand = commandTokens[0].toLowerCase();
            if (primaryCommand === "update" || primaryCommand === "changelog") {
                await postChangelogAnnouncement(CHANGELOG_CHANNEL_ID);
                return;
            }
            if (primaryCommand === "cleankeylogs") {
                await purgeKeyLogsAnnouncement();
                return;
            }
        }

        if (eventDetails.channel_id === HONEY_CHANNEL_ID) {
            handleHoneypot(eventDetails);
        } else if (eventDetails.channel_id === WELCOME_CHANNEL_ID && eventDetails.type === 7) {
            sendWelcomeMessage(eventDetails.author);
        } else if (eventDetails.type >= 8 && eventDetails.type <= 11) {
            sendBoostAnnouncement(eventDetails.author);
        }
        return;
    }

    if (eventName === "GUILD_MEMBER_ADD") {
        sendWelcomeMessage(eventDetails.user);
    }
}

function decodeIncomingPacket(packetBytes) {
    if (typeof packetBytes === 'string') {
        return JSON.parse(packetBytes);
    }
    const decodedText = Buffer.isBuffer(packetBytes)
        ? packetBytes.toString('utf-8')
        : Buffer.from(packetBytes).toString('utf-8');
    return JSON.parse(decodedText);
}

function processGatewayPacket(rawMessage) {
    try {
        const packet = decodeIncomingPacket(rawMessage);
        if (packet.s !== null) lastSequence = packet.s;

        if (packet.op === 10) handleGatewayHello(packet.d);
        if (packet.op === 0) handleGatewayDispatch(packet.t, packet.d);
    } catch (parseError) {
        lastGatewayErrorMsg = parseError.message;
        console.error("[Gateway] Parse error:", parseError.message);
    }
}

function onSocketClosed(closeCode) {
    gatewayState = `closed_${closeCode}`;
    lastGatewayCloseCode = closeCode;
    console.log(`[Gateway] Closed (${closeCode}). Reconnecting in 5s...`);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    setTimeout(connectGateway, 5000);
}

function onSocketError(socketError) {
    gatewayState = 'error';
    lastGatewayErrorMsg = socketError.message || String(socketError);
    console.error("[Gateway] Socket error:", lastGatewayErrorMsg);
}

function bindSocketListeners(socketInstance) {
    if (typeof socketInstance.on === 'function') {
        socketInstance.on('open', () => {
            gatewayState = 'connected_socket';
            console.log("[Gateway] Socket open via EventEmitter.");
        });
        socketInstance.on('message', (packetBytes) => processGatewayPacket(packetBytes));
        socketInstance.on('close', (closeCode) => onSocketClosed(closeCode));
        socketInstance.on('error', (socketError) => onSocketError(socketError));
        return;
    }

    socketInstance.onopen = () => {
        gatewayState = 'connected_socket';
        console.log("[Gateway] Socket open via property.");
    };
    socketInstance.onmessage = (messageEvent) => processGatewayPacket(messageEvent.data);
    socketInstance.onclose = (closeEvent) => onSocketClosed(closeEvent.code);
    socketInstance.onerror = (socketError) => onSocketError(socketError);
}

function connectGateway() {
    console.log("[Gateway] Connecting to Discord Gateway...");
    gatewayState = 'connecting';
    try {
        gatewaySocket = new WSClient("wss://gateway.discord.gg/?v=10&encoding=json");
        bindSocketListeners(gatewaySocket);
    } catch (createError) {
        gatewayState = 'instantiate_error';
        lastGatewayErrorMsg = createError.message;
        console.error("[Gateway] Create error:", createError.message);
        setTimeout(connectGateway, 5000);
    }
}

// 2.5. Discord Server Polish & Live Status / Get-Scripts Panels
const WORKER_ORIGIN = "https://baanhub-auth.forgepanel-fast007x2.workers.dev";
const RULES_CHANNEL_ID = "1544393333974245518";

async function discordApi(method, apiPath, bodyObj = null) {
    const opts = {
        method,
        headers: { Authorization: `Bot ${TOKEN}` }
    };
    if (bodyObj !== null) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(bodyObj);
    }
    const res = await fetch(`https://discord.com/api/v10${apiPath}`, opts);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: res.ok, status: res.status, data };
}

async function upsertPinnedPanel(channelId, messagePayload) {
    const listRes = await discordApi('GET', `/channels/${channelId}/messages?limit=15`);
    let existingMsg = null;
    if (listRes.ok && Array.isArray(listRes.data)) {
        for (const m of listRes.data) {
            if (m.type === 6) {
                await discordApi('DELETE', `/channels/${channelId}/messages/${m.id}`);
            }
        }
        existingMsg = listRes.data.find(m => m.type === 0 && m.author && (m.author.id === botUserId || m.author.bot) && m.embeds && m.embeds.length > 0);
    }
    if (existingMsg) {
        const editRes = await discordApi('PATCH', `/channels/${channelId}/messages/${existingMsg.id}`, messagePayload);
        return { action: 'edited', ok: editRes.ok, status: editRes.status, id: existingMsg.id };
    }
    const postRes = await discordApi('POST', `/channels/${channelId}/messages`, messagePayload);
    if (postRes.ok && postRes.data && postRes.data.id) {
        await discordApi('PUT', `/channels/${channelId}/pins/${postRes.data.id}`);
        return { action: 'created_and_pinned', ok: true, id: postRes.data.id };
    }
    return { action: 'failed', ok: false, status: postRes.status, error: postRes.data };
}

async function syncLivePanels() {
    const summary = { statusPanel: null, scriptsPanel: null, serviceCount: 0 };
    try {
        const svcRes = await fetch(`${WORKER_ORIGIN}/api/v1/public/services`);
        if (!svcRes.ok) return { error: `Worker API HTTP ${svcRes.status}` };
        const svcJson = await svcRes.json();
        const services = Array.isArray(svcJson.services) ? svcJson.services : [];
        summary.serviceCount = services.length;

        const chRes = await discordApi('GET', `/guilds/${GUILD_ID}/channels`);
        if (!chRes.ok || !Array.isArray(chRes.data)) return { error: `Channels fetch HTTP ${chRes.status}` };
        const channels = chRes.data;

        const statusCh = channels.find(c => c.type === 0 && c.name.includes('script-status'));
        const scriptsCh = channels.find(c => c.type === 0 && c.name.includes('get-scripts'));
        if (scriptsCh) getScriptsChannelId = scriptsCh.id;
        const nowUnix = Math.floor(Date.now() / 1000);

        if (statusCh) {
            const workingCount = services.filter(s => !s.maintenanceMode).length;
            const statusLines = services.map(s => {
                const dot = s.maintenanceMode ? '🔴' : '🟢';
                const cleanName = s.name.replace(/\s*\(Baan Hub Native Edition\)/gi, '').trim();
                const tag = s.maintenanceMode
                    ? '`Maintenance`'
                    : (s.keyless ? '`Keyless`' : '`Key 24H`');
                const note = (s.maintenanceMode && s.maintenanceMessage) ? ` — *${s.maintenanceMessage}*` : '';
                return `${dot} **${cleanName}**  ${tag}${note}`;
            }).join('\n');

            const statusEmbed = {
                title: 'Baan Hub — Script Status',
                description: `${statusLines || 'No games available.'}\n\n🟢 **${workingCount}/${services.length} Online** • Updated <t:${nowUnix}:R>`,
                color: workingCount === services.length ? 0x00e676 : 0xffaa00,
                thumbnail: { url: STUDIO_AVATAR_URL },
                footer: { text: 'Baan Hub Studio • Live Status' },
                timestamp: new Date().toISOString()
            };
            summary.statusPanel = await upsertPinnedPanel(statusCh.id, { embeds: [statusEmbed] });
        }

        if (scriptsCh) {
            const scriptsEmbed = {
                title: '⚡ Baan Hub — Script Hub',
                description: `Select a game below to auto-copy its **Loadstring**.\n\n**1.** Click a game button below to copy the script\n**2.** Paste into your Executor and press **Execute**\n**3.** Need a key? Click **🔑 Get Free Key** (free 24H)`,
                color: 0x00f2fe,
                image: { url: STUDIO_BANNER_URL },
                footer: { text: `Baan Hub Studio • ${services.length} Games Available` },
                timestamp: new Date().toISOString()
            };

            const buttons = services.slice(0, 20).map(s => ({
                type: 2,
                style: 5,
                label: `⚡ ${s.name.slice(0, 32)}`,
                url: s.scriptUrl
            }));
            buttons.push({
                type: 2,
                style: 5,
                label: '🔑 Get Free Key (Work.ink)',
                url: 'https://work.ink/2Tq7/baanhub-key'
            });

            const rows = [];
            for (let i = 0; i < buttons.length && rows.length < 5; i += 5) {
                rows.push({ type: 1, components: buttons.slice(i, i + 5) });
            }

            summary.scriptsPanel = await upsertPinnedPanel(scriptsCh.id, {
                embeds: [scriptsEmbed],
                components: rows
            });
        }
    } catch (err) {
        summary.error = err.message;
    }
    return summary;
}

async function setupDiscordPolish() {
    const log = [];
    const chRes = await discordApi('GET', `/guilds/${GUILD_ID}/channels`);
    if (!chRes.ok || !Array.isArray(chRes.data)) throw new Error(`Failed to list channels: ${chRes.status}`);
    const channels = chRes.data;

    // 1. Ensure Categories: 📊 SERVER STATS & 🏠 WELCOME
    let statsCat = channels.find(c => c.type === 4 && c.name.includes('SERVER STATS'));
    if (!statsCat) {
        const created = await discordApi('POST', `/guilds/${GUILD_ID}/channels`, { name: '📊 SERVER STATS', type: 4, position: 0 });
        if (created.ok) { statsCat = created.data; log.push('Created category 📊 SERVER STATS'); }
    }

    let welcomeCat = channels.find(c => c.type === 4 && c.name.includes('WELCOME'));
    if (!welcomeCat) {
        const created = await discordApi('POST', `/guilds/${GUILD_ID}/channels`, { name: '🏠 WELCOME', type: 4, position: 1 });
        if (created.ok) { welcomeCat = created.data; log.push('Created category 🏠 WELCOME'); }
    }

    const newGameCh = channels.find(c => c.id === NEW_GAME_CHANNEL_ID);
    const scriptInfoCatId = (newGameCh && newGameCh.parent_id) ||
        (channels.find(c => c.type === 4 && c.name.toUpperCase().includes('SCRIPT'))?.id) || null;

    // 2. Rename & Organize existing channels
    const patchOps = [
        { id: WELCOME_CHANNEL_ID, body: { name: '👋・welcome', ...(welcomeCat ? { parent_id: welcomeCat.id } : {}) } },
        { id: RULES_CHANNEL_ID, body: { ...(welcomeCat ? { parent_id: welcomeCat.id } : {}) } },
        { id: BOOSTER_LOUNGE_ID, body: { ...(welcomeCat ? { parent_id: welcomeCat.id } : {}) } },
        { id: HONEY_CHANNEL_ID, body: { name: '🍯・do-not-type' } },
        { id: NEW_GAME_CHANNEL_ID, body: { name: '🏀・new-game' } }
    ];

    const chatCh = channels.find(c => c.type === 0 && (c.name === 'chat' || c.name === '💬・chat'));
    if (chatCh && chatCh.name === 'chat') {
        patchOps.push({ id: chatCh.id, body: { name: '💬・chat' } });
    }

    if (statsCat) {
        patchOps.push({ id: ONLINE_ID, body: { parent_id: statsCat.id } });
        patchOps.push({ id: HUMANS_ID, body: { parent_id: statsCat.id } });
        patchOps.push({ id: BOOSTS_ID, body: { parent_id: statsCat.id } });
    }

    for (const op of patchOps) {
        if (!op.id || Object.keys(op.body).length === 0) continue;
        const r = await discordApi('PATCH', `/channels/${op.id}`, op.body);
        log.push(`PATCH ${op.id} (${op.body.name || 'move'}): ${r.status}`);
        await new Promise(res => setTimeout(res, 600));
    }

    // 3. Create read-only 🟢・script-status & ⚡・get-scripts under SCRIPT & INFO
    const readOnlyPerms = [{ id: GUILD_ID, type: 0, deny: '2048' }];
    if (!channels.find(c => c.type === 0 && c.name.includes('script-status'))) {
        const r = await discordApi('POST', `/guilds/${GUILD_ID}/channels`, {
            name: '🟢・script-status',
            type: 0,
            parent_id: scriptInfoCatId,
            topic: 'สถานะสคริปต์ทุกเกมใน Baan Hub อัปเดตอัตโนมัติแบบเรียลไทม์',
            permission_overwrites: readOnlyPerms
        });
        log.push(`Created 🟢・script-status: ${r.status}`);
    }

    if (!channels.find(c => c.type === 0 && c.name.includes('get-scripts'))) {
        const r = await discordApi('POST', `/guilds/${GUILD_ID}/channels`, {
            name: '⚡・get-scripts',
            type: 0,
            parent_id: scriptInfoCatId,
            topic: 'ศูนย์รวมสคริปต์ Loadstring ทุกเกม + ปุ่มรับคีย์ฟรี 24 ชม.',
            permission_overwrites: readOnlyPerms
        });
        log.push(`Created ⚡・get-scripts: ${r.status}`);
    }

    await updateMemberCounts();
    const panels = await syncLivePanels();
    return { actions: log, panels };
}

async function setupPromoChannel() {
    const chRes = await discordApi('GET', `/guilds/${GUILD_ID}/channels`);
    if (!chRes.ok || !Array.isArray(chRes.data)) throw new Error(`Failed to list channels: ${chRes.status}`);
    const channels = chRes.data;

    const feedbackCat = channels.find(c => c.type === 4 && c.name.toUpperCase().includes('FEEDBACK'));
    const scriptInfoCat = channels.find(c => c.type === 4 && c.name.toUpperCase().includes('SCRIPT'));
    const parentId = (feedbackCat && feedbackCat.id) || (scriptInfoCat && scriptInfoCat.id) || null;

    let promoCh = channels.find(c => c.type === 0 && (c.name.includes('youtube-promo') || c.name.includes('promo-videos')));
    let created = false;
    if (!promoCh) {
        const createRes = await discordApi('POST', `/guilds/${GUILD_ID}/channels`, {
            name: '🎥・youtube-promo',
            type: 0,
            parent_id: parentId,
            topic: 'Submit your YouTube promo/showcase video for Practical Basketball to receive +7 Days FREE key!'
        });
        if (!createRes.ok) throw new Error(`Create channel failed: ${createRes.status}`);
        promoCh = createRes.data;
        created = true;
    }

    const promoEmbed = {
        title: '🎥 YouTube Promo Event — Get +7 Days FREE!',
        description: `Create a **YouTube promo / showcase video** for **Baan Hub — Practical Basketball** (with **Auto Farm Rec** unlocked) and get **+7 Days FREE** added to your key!\n\n📋 **How to Submit**\n**1.** Record a showcase/review video using the free script\n**2.** Upload it to **YouTube** (include \`Baan Hub\` & our Discord link in the description)\n**3.** Drop your **YouTube video link** in this channel\n\n🎁 **Reward:** **+7 Days FREE** key extension once verified by Staff!`,
        color: 0xff0050,
        thumbnail: { url: STUDIO_AVATAR_URL },
        image: { url: STUDIO_BANNER_URL },
        footer: { text: 'Baan Hub Studio • YouTube Creator Rewards' },
        timestamp: new Date().toISOString()
    };

    const panelResult = await upsertPinnedPanel(promoCh.id, { embeds: [promoEmbed] });
    return { channelId: promoCh.id, channelName: promoCh.name, created, panelResult };
}

connectGateway();
updateMemberCounts();
setTimeout(() => syncLivePanels().catch(e => console.error('[Panels]', e.message)), 8000);
setInterval(() => {
    updateMemberCounts();
    syncLivePanels().catch(e => console.error('[Panels]', e.message));
}, 6 * 60 * 1000);
