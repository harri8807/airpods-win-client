const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const EventEmitter = require('events');

class NativeBridge extends EventEmitter {
  constructor(projectRoot) {
    super();
    this.projectRoot = projectRoot;
    this.proc = null;
    this.buffer = '';
    this.pending = new Map();
    this.reqSeq = 1;
    this.isStopping = false;
    this.ready = false;
  }

  _resolveBridgeCommand() {
    // 1. Packaged Electron app: bundled PyInstaller standalone bridge.exe
    if (process.resourcesPath) {
      const packagedExe = path.join(process.resourcesPath, 'native', 'bridge.exe');
      if (fs.existsSync(packagedExe)) {
        return { exe: packagedExe, args: [], cwd: path.dirname(packagedExe) };
      }
    }
    // 2. Local prebuilt bridge.exe fallback
    const localExe = path.join(this.projectRoot, 'native', 'dist', 'bridge.exe');
    if (fs.existsSync(localExe) && !fs.existsSync(path.join(this.projectRoot, 'native', '.venv'))) {
      return { exe: localExe, args: [], cwd: path.dirname(localExe) };
    }
    // 3. Development mode: Python venv or system python
    const venvPy = path.join(this.projectRoot, 'native', '.venv', 'Scripts', 'python.exe');
    const pyExe = fs.existsSync(venvPy) ? venvPy : 'python';
    const script = path.join(this.projectRoot, 'native', 'bridge.py');
    return { exe: pyExe, args: ['-u', script], cwd: path.join(this.projectRoot, 'native') };
  }

  start() {
    if (this.proc) return;
    this.isStopping = false;
    const { exe, args, cwd } = this._resolveBridgeCommand();

    this.proc = spawn(exe, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc.stdout.setEncoding('utf-8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        this._handleLine(line);
      }
    });

    this.proc.stderr.setEncoding('utf-8');
    this.proc.stderr.on('data', (chunk) => {
      this.emit('stderr', chunk.toString());
    });

    this.proc.on('exit', (code) => {
      this.proc = null;
      this.ready = false;
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`Bridge exited with code ${code}`));
      }
      this.pending.clear();
      this.emit('exit', code);

      if (!this.isStopping) {
        setTimeout(() => this.start(), 2500);
      }
    });
  }

  _handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type === 'event') {
      if (msg.event === 'ready') {
        this.ready = true;
      }
      this.emit(msg.event, msg.data);
    } else if (msg.type === 'response') {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.data);
      } else {
        entry.reject(new Error(msg.error || 'Bridge request failed'));
      }
    }
  }

  call(action, params = {}, timeoutMs = 15000) {
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.reject(new Error('Native bridge is not running'));
    }
    const id = String(this.reqSeq++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Bridge call timed out: ${action}`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ id, action, params }) + '\n';
      this.proc.stdin.write(payload, 'utf-8');
    });
  }

  stop() {
    this.isStopping = true;
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {}
      this.proc = null;
    }
  }
}

module.exports = { NativeBridge };
