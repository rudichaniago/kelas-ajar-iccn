/* Jembatan Supabase untuk Dashboard Kelas AJAR ICCN.
   Menyediakan window.claude.use('db'|'user'|'downloads') dengan antarmuka yang sama
   seperti versi artifact, tetapi datanya disimpan di Supabase (RLS menjaga peran PIC/anggota). */
(() => {
  const cfg = window.AJAR_CONFIG || {};
  if (!cfg.url || !cfg.key || !window.supabase) { console.warn('Supabase belum dikonfigurasi, mode lokal'); return; }
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  window.AJAR_SB = sb;

  const sessionP = sb.auth.getSession().then(r => r.data.session).catch(() => null);
  const picP = sessionP.then(async s => {
    if (!s) return false;
    const { data, error } = await sb.rpc('is_pic');
    return !error && data === true;
  });

  const mapErr = e => {
    const msg = (e && e.message) || '';
    if ((e && e.code === '42501') || /row-level security|permission denied/i.test(msg)) return { code: 'invalid_argument', message: msg };
    if (e && e.code === '23514') return { code: 'quota_exceeded', message: msg };
    return { code: 'unavailable', message: msg };
  };
  const meta = { fromCache: false, hasPendingWrites: false };
  const snapOf = rows => ({ docs: rows.map(r => ({ id: r.id, exists: true, data: () => r.data })), empty: !rows.length, metadata: meta });

  /* realtime: setiap perubahan pada tabel docs memicu muat ulang koleksi terkait */
  const listeners = new Set();
  let channel = null;
  const ensureChannel = () => {
    if (channel) return;
    channel = sb.channel('ajar-docs')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
        const c = (p.new && p.new.coll) || (p.old && p.old.coll);
        listeners.forEach(l => { if (!c || l.coll === c) l.kick(); });
      })
      .subscribe();
    setInterval(() => listeners.forEach(l => l.kick()), 45000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) listeners.forEach(l => l.kick()); });
  };
  /* penjaga: jangan terapkan hasil baca yang dimulai sebelum/selama penulisan (mencegah data lama menimpa) */
  const wst = {};
  const W = c => (wst[c] = wst[c] || { n: 0, v: 0 });
  const kickColl = c => listeners.forEach(l => { if (l.coll === c) l.kick(); });
  const tracked = async (coll, fn) => {
    const w = W(coll); w.n++; w.v++;
    try { return await fn(); } finally { w.n--; w.v++; kickColl(coll); }
  };
  const listen = (coll, run) => {
    let t = null;
    const guarded = async () => {
      const w = W(coll);
      if (w.n > 0) { l.kick(); return; }
      const v = w.v;
      await run(() => w.v === v && w.n === 0);
    };
    const l = { coll, kick: () => { clearTimeout(t); t = setTimeout(guarded, 300); } };
    listeners.add(l); ensureChannel(); guarded();
    return () => listeners.delete(l);
  };

  const docRef = (coll, id) => ({
    set(body) {
      return tracked(coll, async () => {
        const { error } = await sb.from('docs').upsert({ coll, id, data: body }, { onConflict: 'coll,id' });
        if (error) throw mapErr(error);
      });
    },
    delete() {
      return tracked(coll, async () => {
        const { error } = await sb.from('docs').delete().eq('coll', coll).eq('id', id);
        if (error) throw mapErr(error);
      });
    },
    onSnapshot(cb, onErr) {
      return listen(coll, async fresh => {
        const { data, error } = await sb.from('docs').select('id,data').eq('coll', coll).eq('id', id).maybeSingle();
        if (!fresh()) return;
        if (error) { onErr && onErr(mapErr(error)); return; }
        cb({ id, exists: !!data, data: () => (data ? data.data : undefined), metadata: meta });
      });
    }
  });

  const db = {
    collection: coll => ({
      doc: id => docRef(coll, id),
      onSnapshot(cb, onErr) {
        return listen(coll, async fresh => {
          const { data, error } = await sb.from('docs').select('id,data').eq('coll', coll).order('updated_at', { ascending: true }).limit(2000);
          if (!fresh()) return;
          if (error) { onErr && onErr(mapErr(error)); return; }
          cb(snapOf(data || []));
        });
      }
    }),
    doc: path => { const [c, i] = path.split('/'); return docRef(c, i); }
  };

  const user = {
    id: async () => { const s = await sessionP; return s ? s.user.id : null; },
    isOwner: () => picP,
    can: async () => !!(await sessionP),
    canEdit: async () => !!(await sessionP)
  };

  const downloads = {
    async save({ filename, data }) {
      const type = /\.pdf$/i.test(filename) ? 'application/pdf' : /\.csv$/i.test(filename) ? 'text/csv;charset=utf-8'
        : /\.html?$/i.test(filename) ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8';
      const blob = data instanceof Blob ? data : new Blob([data], { type });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
  };

  window.claude = {
    use: async name => {
      if (name === 'db') return db;
      if (name === 'user') return user;
      if (name === 'downloads') return downloads;
      throw { code: 'unsupported' };  // fitur AI tidak tersedia di versi GitHub Pages
    }
  };

  /* ---------- panel masuk / daftar anggota ---------- */
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ui = async () => {
    const box = document.getElementById('authBox');
    if (!box) return;
    const s = await sessionP, pic = await picP;
    if (s) {
      box.innerHTML = `<div class="ab-who">${esc(s.user.email)}<br><small>${pic ? 'PIC' : 'Anggota'}</small></div><button class="sm ghost ab-btn" id="abOut">Keluar</button>`;
      document.getElementById('abOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };
    } else {
      box.innerHTML = `<button class="sm ghost ab-btn" id="abIn">Masuk / Daftar anggota</button>`;
      document.getElementById('abIn').onclick = openDlg;
      if (!document.getElementById('abFloat')) {
        const f = document.createElement('button');
        f.id = 'abFloat'; f.className = 'pri'; f.textContent = 'Masuk / Daftar anggota';
        f.style.cssText = 'position:fixed;top:14px;right:16px;z-index:8;box-shadow:0 6px 18px rgba(229,51,15,.35)';
        f.onclick = openDlg; document.body.appendChild(f);
      }
    }
  };
  const openDlg = () => {
    let d = document.getElementById('authDlg');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'authDlg';
      d.innerHTML = `<form method="dialog" id="abForm"><div class="dh"><h3 id="abT">Masuk anggota Kelas AJAR</h3><button class="sm ghost" value="x" formnovalidate style="color:#fff;border-color:rgba(255,255,255,.5)">Tutup</button></div>
        <div class="db"><div class="form">
          <label class="w">Email<input name="email" type="email" autocomplete="email" required></label>
          <label class="w">Kata sandi (minimal 8 karakter)<input name="pw" type="password" minlength="8" autocomplete="current-password" required></label>
          <p class="note w" id="abMsg">Belum punya akun? Isi email dan kata sandi baru, lalu pilih <b>Daftar</b>. Anggota dapat mengirim usulan topik, narasumber, dan masukan; kurasi tetap oleh PIC.</p>
        </div></div>
        <div class="df"><button class="ghost" value="up" id="abUp">Daftar</button><button class="pri" value="in" id="abGo">Masuk</button></div></form>`;
      document.body.appendChild(d);
      const f = d.querySelector('#abForm'), msg = d.querySelector('#abMsg');
      f.addEventListener('submit', async e => {
        const act = e.submitter && e.submitter.value;
        if (act === 'x') return;
        e.preventDefault();
        const email = f.email.value.trim(), password = f.pw.value;
        msg.textContent = 'Memproses…';
        const r = act === 'up' ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
                               : await sb.auth.signInWithPassword({ email, password });
        if (r.error) {
          const m = r.error.message || '';
          msg.textContent = /Invalid login/i.test(m) ? 'Email atau kata sandi salah.' : /already registered/i.test(m) ? 'Email sudah terdaftar, silakan pilih Masuk.'
            : /not confirmed/i.test(m) ? 'Email belum dikonfirmasi. Periksa kotak masuk Anda.' : 'Gagal: ' + m;
          return;
        }
        if (!r.data.session) { msg.textContent = 'Pendaftaran tercatat. Periksa email Anda untuk konfirmasi, lalu masuk.'; return; }
        location.reload();
      });
    }
    d.showModal();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui); else ui();
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') ui(); });
})();
