const frames = { M1:60, M5:300, M15:900, M30:1800, H1:3600, H4:14400 };
const instruments = { XAUUSD:[3900, 4, 2, .25], EURUSD:[1.085, .0003, 5, .00012], BTCUSD:[85000, 170, 2, 8] };
const events = {
  scylla: 'US CPI',
  jormungandr: 'US Nonfarm Payrolls',
  leviatan: 'US Core PCE Price Index',
};
const storageKey = 'gegeterminal-offline-portfolio-v2';
const candleCache = new Map();
let serial = 10000;
let scheduled = [];
let drawings = {};
let notes = {};
try {
  ({ drawings = {}, notes = {} } = JSON.parse(localStorage.getItem(storageKey) || '{}'));
} catch {}
const saveWorkspace = () => {
  try { localStorage.setItem(storageKey, JSON.stringify({ drawings, notes })); } catch {}
};

const state = {
  provider:'EXNESS', environment:'SIMULATION', scope:'portfolio-local', account:'SIMULASI',
  connected:true, trading_enabled:true, currency:'USC', unresolved:0,
  account_state:{balance:'10000.00', equity:'10000.00', used_margin:'0.00'},
  stream:{events:true, ticks:true}, selection:{symbol:'XAUUSD', timeframe:'H1'},
  instruments:Object.keys(instruments), positions:[], orders:[], plans:[], intents:[],
  journal:[], notes, rest:{active:false, until:0, streak:0},
};

function candles(symbol, timeframe, before) {
  const step = frames[timeframe];
  const [base, amplitude] = instruments[symbol];
  const end = before ? Math.floor((before - 1) / step) * step : Math.floor(Date.now() / 1000 / step) * step;
  const key = symbol + ':' + timeframe + ':' + end;
  if (!candleCache.has(key)) {
    const rows = Array.from({length:180}, (_, index) => {
      const time = end - (179 - index) * step;
      const k = time / step;
      const path = n => base + (Math.sin(n*.16)*2.7 + Math.sin(n*.43)*1.5 + Math.sin(n*2.17)*.9) * amplitude;
      const open = path(k);
      const close = path(k + 1);
      return {
        time, open, close, final: !!before || index < 179,
        high: Math.max(open, close) + (.25 + Math.abs(Math.sin(k*4.1))*.9) * amplitude,
        low: Math.min(open, close) - (.25 + Math.abs(Math.cos(k*3.6))*.9) * amplitude,
        volume: 60 + Math.round(Math.abs(Math.sin(k*2.3))*180),
      };
    });
    if (candleCache.size >= 24) candleCache.delete(candleCache.keys().next().value);
    candleCache.set(key, rows);
  }
  return candleCache.get(key);
}

function market(symbol, timeframe) {
  const [,amplitude,digits,spread] = instruments[symbol];
  const rows = candles(symbol, timeframe);
  const time = Date.now();
  const last = rows.at(-1);
  const bid = Number((last.close + Math.sin(time / 7300) * amplitude * .22).toFixed(digits));
  const live = {...last, close:bid, low:Math.min(last.low,bid), high:Math.max(last.high,bid)};
  return {
    symbol, timeframe, candles:[...rows.slice(0,-1), live],
    quote:{instrument:symbol,bid,ask:Number((bid+spread).toFixed(digits)),received_at:time,time_msc:time},
    spec:{instrument:symbol,point_digits:digits,volume_min:'0.01',volume_max:'100',volume_step:'0.01',exec_mode:'market',trade_mode:'enabled'},
  };
}

function snapshot() {
  const {symbol,timeframe} = state.selection;
  const drawing_frames = Object.fromEntries(Object.keys(frames).map(frame => [frame,drawings[symbol+':'+frame] || []]));
  return structuredClone({
    ...state, notes, observed_at:Date.now(), market:market(symbol,timeframe),
    drawings:drawing_frames[timeframe], drawing_frames,
  });
}

function invalid(message) {
  throw Object.assign(new Error(message + ' · input'), {apiError:{ok:false, code:message, stage:'input'}});
}

function optionalPrice(value) {
  if (value === undefined || value === '' || value === null || value === 0) return undefined;
  const price = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(price) || price <= 0) invalid('Masukkan harga SL/TP yang valid');
  return String(price);
}

function protection(position, sl, tp) {
  let order = state.orders.find(item => item.position_id === position.position_id);
  if (!order && (sl || tp)) {
    order = {order_id:String(++serial), position_id:position.position_id, instrument:position.instrument, order_type:'sltp', state:'placed'};
    state.orders.push(order);
  }
  if (order && sl) order.stop_loss_price = sl;
  if (order && tp) order.take_profit_price = tp;
}

function validateOrder(input) {
  const volume = Number(String(input.volume).replace(',', '.'));
  if (!Object.hasOwn(instruments,input.instrument) || !['buy','sell'].includes(input.side) || !(volume >= .01 && volume <= 100) || Math.abs(volume*100-Math.round(volume*100)) > 1e-6) invalid('Gunakan lot 0.01–100 dengan kelipatan 0.01');
  return volume.toFixed(2);
}

function fill(input, plan) {
  if (state.positions.length) invalid('Selesaikan posisi simulasi yang aktif dahulu');
  const scene = document.getElementById('stillwater');
  if (scene.dataset.ready !== 'true' || scene.dataset.tradeState === 'settling' || scene.dataset.tradeState === 'open') invalid('Tunggu animasi sebelumnya selesai');
  const volume = validateOrder(input);
  const {instrument,side} = input;
  const quote = market(instrument,state.selection.timeframe).quote;
  const entry = String(plan?.entry ?? (side === 'buy' ? quote.ask : quote.bid));
  const sl = optionalPrice(plan?.sl ?? input.stop_loss_price);
  const tp = optionalPrice(plan?.tp ?? input.take_profit_price);
  const position = {position_id:String(++serial), instrument, direction:side, open_price:entry, volume, state:'open'};
  if (plan) {
    state.orders = state.orders.filter(item => item.order_id !== plan.order_id);
    Object.assign(plan,{state:'FILLED',position_id:position.position_id,revision:String(++serial)});
  }
  state.positions.push(position);
  state.journal.push({id:position.position_id,instrument,side,volume,entry,openedAt:new Date().toISOString(),closed:false,net:null,currency:'USC',reason:null});
  protection(position,sl,tp);
}

function closePosition(id, reason) {
  if (!state.positions.some(position => position.position_id === id)) invalid('Pilih posisi simulasi dahulu');
  const journal = state.journal.find(item => item.id === id);
  const net = reason === 'TP' ? 18 : reason === 'SL' ? -9 : 0;
  Object.assign(journal,{closed:true,closedAt:Date.now(),reason,net:net.toFixed(2)});
  state.positions = state.positions.filter(position => position.position_id !== id);
  state.orders = state.orders.filter(order => order.position_id !== id);
  state.account_state.balance = (Number(state.account_state.balance)+net).toFixed(2);
  state.account_state.equity = state.account_state.balance;
  for (const plan of state.plans.filter(item => item.position_id === id)) {
    Object.assign(plan,{state:'CLOSED',revision:String(++serial)});
  }
}

function confirm(input) {
  const row = {id:input.id,status:'CONFIRMED',instrument:input.instrument??state.selection.symbol,side:input.side??'',volume:input.volume??'',created_at:Date.now(),operation_id:String(++serial)};
  state.intents.unshift(row);
  state.intents = state.intents.slice(0,30);
  return row;
}

function orderCommand(input) {
  if (input.kind === 'pending') {
    const volume = validateOrder(input);
    const entry = Number(optionalPrice(input.entry));
    if (!Number.isFinite(entry)) invalid('Isi harga entry pending');
    const sl = optionalPrice(input.sl), tp = optionalPrice(input.tp);
    const quote = market(input.instrument,input.timeframe).quote;
    const kind = input.side === 'buy' ? (entry < quote.ask ? 'limit' : 'stop') : (entry > quote.bid ? 'limit' : 'stop');
    const order_id = String(++serial);
    const plan = {drawing_id:input.drawing_id,intent_id:input.id,last_intent:input.id,symbol:input.instrument,timeframe:input.timeframe,side:input.side,volume:Number(volume),time1:input.time1,time2:input.time2,entry,sl:Number(sl||0),tp:Number(tp||0),state:'PLACED',operation_state:'CONFIRMED',pending_kind:kind,order_id,position_id:'',revision:String(++serial)};
    state.plans.push(plan);
    state.orders.push({order_id,order_type:kind,state:'placed',direction:input.side,instrument:input.instrument,price:String(entry),volume,stop_loss_price:sl,take_profit_price:tp});
  } else if (input.kind === 'close') {
    closePosition(input.position_id,'MANUAL');
  } else if (input.kind === 'protect') {
    const position = state.positions.find(item => item.position_id === input.position_id);
    if (!position) invalid('Posisi sudah ditutup');
    protection(position, optionalPrice(input.sl), optionalPrice(input.tp));
  } else if (input.kind === 'cancel') {
    state.orders = state.orders.filter(order => order.order_id !== input.order_id);
    for (const plan of state.plans.filter(item => item.order_id === input.order_id && item.state === 'PLACED')) {
      Object.assign(plan,{state:'CANCELLED',revision:String(++serial)});
    }
  } else if (input.kind === 'edit') {
    const plan = state.plans.find(item => item.drawing_id === input.drawing_id && item.revision === input.revision && ['PLACED','FILLED'].includes(item.state));
    if (!plan) invalid('Pilih ulang plan simulasi');
    const sl = optionalPrice(input.sl), tp = optionalPrice(input.tp);
    const entry = optionalPrice(input.entry);
    if (!plan.position_id && entry) plan.entry = Number(entry);
    if (sl) plan.sl = Number(sl);
    if (tp) plan.tp = Number(tp);
    plan.revision = String(++serial);
    if (plan.position_id) protection(state.positions.find(item => item.position_id === plan.position_id), sl, tp);
    else {
      const order = state.orders.find(item => item.order_id === plan.order_id);
      Object.assign(order,{price:String(plan.entry),stop_loss_price:sl,take_profit_price:tp});
    }
  } else invalid('Perintah simulasi tidak tersedia');
  return confirm(input);
}

function workspace(input) {
  if (input.kind === 'note') {
    notes[input.id] = {...notes[input.id],createdAt:notes[input.id]?.createdAt??Date.now(),...input.patch,updatedAt:Date.now()};
    saveWorkspace();
    return {saved:true};
  }
  const key = input.symbol + ':' + input.timeframe;
  if (input.kind === 'drawings') drawings[key] = structuredClone(input.value);
  else if (input.kind === 'drawingPatch') {
    const next = {...drawings};
    for (const {frame,before,after} of input.changes) {
      const frameKey = input.symbol + ':' + frame;
      const rows = new Map((next[frameKey] || []).map(row => [row.id,row]));
      if (before) rows.delete(before.id);
      if (after) rows.set(after.id,after);
      next[frameKey] = [...rows.values()];
    }
    drawings = next;
  } else invalid('Perintah workspace tidak tersedia');
  saveWorkspace();
  return snapshot();
}

export async function request(path, input = {}) {
  switch (path) {
    case '/api/state':
    case '/api/refresh':
      return snapshot();
    case '/api/select':
      if (!Object.hasOwn(frames,input.timeframe) || !Object.hasOwn(instruments,input.symbol)) invalid('Instrumen atau timeframe tidak tersedia');
      state.selection = {symbol:input.symbol,timeframe:input.timeframe};
      return snapshot();
    case '/api/history':
    case '/api/profile-volume':
    case '/api/secondary-chart': {
      const {symbol,timeframe} = {...state.selection,...input};
      if (!Object.hasOwn(frames,timeframe) || !Object.hasOwn(instruments,symbol)) invalid('Chart tidak tersedia');
      if (path === '/api/secondary-chart') return market(symbol,timeframe);
      return {candles:candles(symbol,timeframe,input.before)};
    }
    case '/api/news/refresh':
      return {status:'SIMULATION',events:structuredClone(scheduled),fresh:true,fetchedAt:Date.now()};
    case '/api/workspace': return workspace(input);
    case '/api/market':
      fill(input);
      return confirm(input);
    case '/api/command': return orderCommand(input);
    default: invalid('Aksi tidak tersedia di simulasi');
  }
}

export function mountSimulation(button, refresh) {
  const scene = document.getElementById('stillwater');
  const panel = document.createElement('section');
  panel.id = 'simulation-panel';
  panel.className = 'exness-drawer simulation-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <button type="button" class="drawer-close" aria-label="Tutup skenario">Tutup ×</button>
    <h2>Skenario simulasi</h2>
    <label for="simulation-scenario">News simulasi</label>
    <select id="simulation-scenario">
      <option value="normal">Trade biasa</option>
      <option value="scylla">CPI · Scylla</option>
      <option value="jormungandr">NFP · Jörmungandr</option>
      <option value="leviatan">Core PCE · Leviatan</option>
    </select>
    <div class="simulation-actions">
      <button type="button" id="simulation-entrance">Boss Entrance</button>
      <button type="button" id="simulation-escape">Boss Escape</button>
      <button type="button" id="simulation-fill">Isi pending</button>
    </div>
    <div class="simulation-actions">
      <button type="button" data-result="TP">Simulasikan TP</button>
      <button type="button" data-result="SL">Simulasikan SL</button>
      <button type="button" data-result="MANUAL">Tutup netral</button>
    </div>
    <p role="status" id="simulation-status">Gunakan BUY atau SELL di toolbar untuk mencoba entry.</p>
  `;
  scene.append(panel);
  button.textContent = 'Skenario';
  button.setAttribute('aria-expanded','false');
  button.setAttribute('aria-controls',panel.id);
  function show(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded',String(open));
  }
  button.onclick = () => show(panel.hidden);
  panel.querySelector('.drawer-close').onclick = () => show(false);
  const select = panel.querySelector('select');
  const entrance = panel.querySelector('#simulation-entrance');
  const escape = panel.querySelector('#simulation-escape');
  const status = panel.querySelector('#simulation-status');
  function setNews(event) {
    scheduled = event ? [{id:'demo-'+(++serial),title:event,currency:'USD',impact:'High',origin:'simulation',time:Date.now()}] : [];
    window.dispatchEvent(new Event('preview:news'));
  }
  function apply(operation, message) {
    try {
      operation();
      status.textContent = message;
      refresh();
    } catch (error) {
      status.textContent = error.message;
    }
  }
  select.onchange = () => { setNews(null); render(); };
  entrance.onclick = () => {
    setNews(events[select.value]);
    status.textContent = 'Boss muncul. Setelah entrance, gunakan BUY atau SELL untuk memulai tarikan berat.';
  };
  escape.onclick = () => {
    setNews(null);
    status.textContent = 'Skenario berita berakhir.';
    render();
  };
  panel.querySelector('#simulation-fill').onclick = () => apply(() => {
    const plan = state.plans.find(item => item.state === 'PLACED');
    if (!plan) invalid('Tempatkan Long/Short pada chart dahulu');
    fill({instrument:plan.symbol,side:plan.side,volume:plan.volume},plan);
  }, 'Pending terisi.');
  const outcomes = [...panel.querySelectorAll('[data-result]')];
  for (const control of outcomes) control.onclick = () => apply(() => {
    if (!state.positions[0]) invalid('Buka posisi simulasi dahulu');
    closePosition(state.positions[0].position_id,control.dataset.result);
  }, 'Hasil dicatat ke jurnal. Animasi mengikuti posisi.');
  function render() {
    const busy = !!state.positions.length || ['open','settling'].includes(scene.dataset.tradeState);
    select.disabled = busy;
    entrance.disabled = busy || select.value === 'normal' || scene.dataset.ready !== 'true';
    escape.disabled = busy || !scheduled.length;
    outcomes.forEach(control => {control.disabled = !state.positions.length;});
  }
  new MutationObserver(render).observe(scene,{attributes:true,attributeFilter:['data-ready','data-trade-state']});
  window.addEventListener('exness:state',render);
  render();
}
