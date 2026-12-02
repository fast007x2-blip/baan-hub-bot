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
            [ONLINE_ID, `🔒 Online Members: ${fmt(online)}`],
            [HUMANS_ID, `🔒 Humans: ${fmt(humans)}`],
            [BOOSTS_ID, `🔒 Boosts: ${fmt(boosts)}`]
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

async function sendWelcomeMessage(user) {
    if (!user || user.bot) return;
    if (welcomedUsers.has(user.id)) return;
    welcomedUsers.add(user.id);
    setTimeout(() => welcomedUsers.delete(user.id), 60000);

    console.log(`[Welcome] Sending welcome card for: ${user.username} (${user.id})`);

    const avatarUrl = user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
        : 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/baan-hub-logo.png';

    const embed = {
        title: '🎉 Welcome to Baan Hub! ยินดีต้อนรับสู่ Baan Hub',
        description: `สวัสดี <@${user.id}> ยินดีต้อนรับสู่ครอบครัว **Baan Hub** 🏠✨\n\n⚡ **เริ่มต้นใช้งานง่ายๆ**:\n• รับสคริปต์ฟรี Keyless ทุกเกมได้ที่ห้อง <#${NEW_GAME_CHANNEL_ID}>\n• อ่านกฎและข้อปฏิบัติที่ห้อง <#1544393333974245518>\n• ดูข่าวสารและการอัปเดตใหม่ๆ ที่ห้อง <#1544393338122141746>\n• แลกเปลี่ยนและพูดคุยได้ที่ห้อง <#1546462933603590184>\n\nขอให้สนุกกับการเล่นเกมและฟาร์มอย่างปลอดภัยครับ! 🚀`,
        color: 5268720,
        thumbnail: { url: avatarUrl },
        image: { url: 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/baan-hub-cover.png' },
        footer: { text: `Baan Hub • Official Community${lastMemberCount ? ' • Member #' + lastMemberCount : ''}` },
        timestamp: new Date().toISOString()
    };

    const components = [{
        type: 1,
        components: [
            { type: 2, style: 5, label: '🏀 รับสคริปต์ฟรี (Get Scripts)', url: `https://discord.com/channels/${GUILD_ID}/${NEW_GAME_CHANNEL_ID}` },
            { type: 2, style: 5, label: '⭐ GitHub Repository', url: 'https://github.com/fast007x2-blip/baan-hub' }
        ]
    }];

    try {
        const welcomeResponse = await fetch(`https://discord.com/api/v10/channels/${WELCOME_CHANNEL_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                content: `👋 ยินดีต้อนรับ <@${user.id}> เข้าสู่ **Baan Hub**!`,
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
        image: { url: 'https://raw.githubusercontent.com/fast007x2-blip/baan-hub/main/baan-hub-cover.png' },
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

connectGateway();
updateMemberCounts();
setInterval(updateMemberCounts, 6 * 60 * 1000);
