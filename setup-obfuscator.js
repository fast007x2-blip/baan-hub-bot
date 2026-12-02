const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let setupPromise = null;

function hasCommand(cmd) {
    try {
        execSync(`which ${cmd}`, { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

function runSetupSync() {
    if (process.platform !== 'linux') return;

    const binDir = path.join(__dirname, 'obfuscator', 'bin');
    fs.mkdirSync(binDir, { recursive: true });

    try {
        const darkluaPath = path.join(binDir, 'darklua');
        if (!fs.existsSync(darkluaPath)) {
            console.log('[Setup] Downloading darklua v0.19.0 (linux-x86_64)...');
            execSync(`curl -sSL "https://github.com/seaofvoices/darklua/releases/download/v0.19.0/darklua-linux-x86_64.zip" -o "${binDir}/darklua.zip"`, { stdio: 'inherit' });
            execSync(`unzip -o "${binDir}/darklua.zip" -d "${binDir}"`, { stdio: 'inherit' });
            fs.unlinkSync(path.join(binDir, 'darklua.zip'));
            fs.chmodSync(darkluaPath, 0o755);
            console.log('[Setup] darklua ready.');
        }
    } catch (err) {
        console.warn('[Setup] darklua install warning:', err.message);
    }

    try {
        const luaPath = path.join(binDir, 'lua5.1');
        let luaWorks = false;
        if (fs.existsSync(luaPath)) {
            try {
                execSync(`"${luaPath}" -v`, { stdio: 'ignore' });
                luaWorks = true;
            } catch {
                fs.unlinkSync(luaPath);
            }
        }
        if (!hasCommand('lua5.1') && !luaWorks) {
            console.log('[Setup] Building Lua 5.1.5 from official source (make generic, zero readline)...');
            const srcDir = path.join(binDir, 'lua-src');
            fs.rmSync(srcDir, { recursive: true, force: true });
            fs.mkdirSync(srcDir, { recursive: true });
            execSync(`curl -sSL "https://www.lua.org/ftp/lua-5.1.5.tar.gz" -o "${srcDir}/lua.tar.gz"`, { stdio: 'inherit' });
            execSync(`tar -xzf "${srcDir}/lua.tar.gz" -C "${srcDir}"`, { stdio: 'inherit' });
            execSync(`make -C "${srcDir}/lua-5.1.5" generic`, { stdio: 'inherit' });
            fs.copyFileSync(path.join(srcDir, 'lua-5.1.5', 'src', 'lua'), luaPath);
            fs.chmodSync(luaPath, 0o755);
            fs.rmSync(srcDir, { recursive: true, force: true });
            execSync(`"${luaPath}" -v`, { stdio: 'inherit' });
            console.log('[Setup] lua5.1 built and verified.');
        }
    } catch (buildErr) {
        console.warn('[Setup] lua5.1 build failed:', buildErr.message);
    }
}

function ensureObfuscatorReady() {
    if (!setupPromise) {
        setupPromise = Promise.resolve().then(() => runSetupSync());
    }
    return setupPromise;
}

if (require.main === module) {
    runSetupSync();
}

module.exports = { ensureObfuscatorReady };
