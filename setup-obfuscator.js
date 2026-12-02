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
        if (!hasCommand('lua5.1') && !fs.existsSync(luaPath)) {
            console.log('[Setup] Downloading Lua 5.1.5 (Linux x86_64)...');
            execSync(`curl -sSL -A "curl/8.0" "https://sourceforge.net/projects/luabinaries/files/5.1.5/Tools%20Executables/lua-5.1.5_Linux26g4_64_bin.tar.gz/download" -o "${binDir}/lua51.tar.gz"`, { stdio: 'inherit' });
            execSync(`tar -xzf "${binDir}/lua51.tar.gz" -C "${binDir}"`, { stdio: 'inherit' });
            fs.unlinkSync(path.join(binDir, 'lua51.tar.gz'));
            if (fs.existsSync(luaPath)) fs.chmodSync(luaPath, 0o755);
            console.log('[Setup] lua5.1 ready.');
        }
    } catch (err) {
        console.warn('[Setup] prebuilt lua5.1 fallback to source build:', err.message);
        try {
            const srcDir = path.join(binDir, 'lua-src');
            fs.mkdirSync(srcDir, { recursive: true });
            execSync(`curl -sSL "https://www.lua.org/ftp/lua-5.1.5.tar.gz" -o "${srcDir}/lua.tar.gz"`, { stdio: 'inherit' });
            execSync(`tar -xzf "${srcDir}/lua.tar.gz" -C "${srcDir}"`, { stdio: 'inherit' });
            execSync(`make -C "${srcDir}/lua-5.1.5" generic`, { stdio: 'inherit' });
            fs.copyFileSync(path.join(srcDir, 'lua-5.1.5', 'src', 'lua'), path.join(binDir, 'lua5.1'));
            fs.chmodSync(path.join(binDir, 'lua5.1'), 0o755);
            fs.rmSync(srcDir, { recursive: true, force: true });
            console.log('[Setup] lua5.1 built from source.');
        } catch (buildErr) {
            console.warn('[Setup] lua5.1 build failed:', buildErr.message);
        }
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
