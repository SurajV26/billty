import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, Building2, CalendarDays, Check, ChevronDown, ClipboardList,
  DatabaseBackup, Eye, FileCheck2, FileText, Folder, House, ImagePlus, MapPin, MessageCircle,
  Package, Pencil, Plus, ReceiptIndianRupee, Search, Share2, ShieldCheck, Sparkles, Trash2, Truck, Upload, X,
} from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource/kalam/400.css';
import './style.css';
import {
  blankRecord, companyErrors, companyForBilty, conditions, dateLabel, displayDate, docketKey, exportBackup,
  fileName, initialState, isAndroid, loadState, modes, money, nextDocket, parties, partyFields,
  persist, readBackup, recordErrors, reportRange, today, totals,
} from './model.js';
import { download, handlePdf, handleReport, prepareCompanyImage } from './files.js';
import { makeBiltyReport, makePdf, renderBilty } from './pdf.js';
import { buildSuggestions, matchingSuggestions } from './suggestions.js';

const navigation = [
  ['home', 'Overview', House, 'Home'],
  ['records', 'Bilty Records', ClipboardList, 'Bilties'],
  ['settings', 'Company Settings', Building2, 'Company'],
  ['backup', 'Backup & Restore', DatabaseBackup, 'Backup'],
];
const steps = [
  ['Shipment', Truck], ['Parties', Building2], ['Goods', Package],
  ['Payment', ReceiptIndianRupee], ['Signatures', FileCheck2],
];
const newKey = 'new';
const rupeeField = { inputMode: 'decimal', max: 12 };
const shipmentExamples = {
  docket: '0042', from: 'Faridabad (HR)', to: 'Jaipur (RJ)', packages: '12', packageType: 'Carton',
  actualWeight: '250.50 kg', chargeable: '250.50 kg', description: 'Machine parts in 4 wooden crates',
  insuranceCompany: 'Example General Insurance', policyNumber: 'POL-2026-0142', insuranceValue: '50000.00',
  invoice: 'INV-2026-001', size: '60 × 40 × 30 cm', invoiceValue: '18000.00', truck: 'DL01 AB 1234',
  taxPaidBy: 'Consignor, if the sender pays', selection: 'Transport, if the transporter pays',
  tin: '07123456789', waybill: '1234 5678 9012', mode: 'TO PAY, if the receiver pays on delivery',
  freight: '2500.00', fov: '50.00', handling: '150.00', docketCharge: '40.00', codCharge: '75.00',
  fuel: '125.00', oda: '200.00', tax: '0.00', codAmount: '5000.00',
  instructions: 'Call the receiver before delivery', receiver: 'Ravi Sharma', receivedTime: '14:30',
};
const partyExamples = {
  address: 'Plot 27, Sector 6, Industrial Estate', city: 'Faridabad', state: 'Haryana',
  pin: '121006', contact: 'Anita Sharma', mobile: '98xxxxxx10', gstin: '06ABCDE1234F1Z5',
};

function Button({ icon: Icon, children, variant = 'secondary', className = '', ...props }) {
  return <button type="button" className={'button ' + variant + ' ' + className} {...props}>
    {Icon && <Icon size={17} strokeWidth={2} aria-hidden="true" />}{children}
  </button>;
}

function Field({ name, label, value, onChange, error, required, full, area, options, upper, max = 100,
  type = 'text', example, placeholder, inputMode, prefix, hint, suggestions = [], onSuggestion, action }) {
  const [focused, setFocused] = useState(false);
  const id = 'input-' + name;
  const matches = focused ? matchingSuggestions(suggestions, value) : [];
  const help = example || hint;
  const entryPlaceholder = placeholder || (example ? 'e.g. ' + example : undefined);
  const describedBy = [error && id + '-error', focused && help && id + '-hint'].filter(Boolean).join(' ');
  const change = event => {
    setFocused(true);
    onChange(upper ? event.target.value.toUpperCase() : event.target.value);
  };
  const common = { id, name, value: value || '', 'aria-invalid': !!error, 'aria-describedby': describedBy || undefined,
    onChange: change, onClick: () => setFocused(true), required };
  return <div className={'field' + (full ? ' full' : '')} onFocusCapture={() => setFocused(true)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onKeyDown={event => { if (event.key === 'Escape') setFocused(false); }}>
    <label htmlFor={id}>{label}{required && <span className="req"> *</span>}</label>
    {options ? <div className="select-wrap">
      <select {...common}><option value="">{placeholder || 'Choose an option'}</option>
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select><ChevronDown size={15} aria-hidden="true"/>
    </div> : area ? <textarea {...common} rows={3} maxLength={max} placeholder={entryPlaceholder} />
      : <div className={prefix ? 'money-input' : undefined}>{prefix && <span>{prefix}</span>}
        <input {...common} type={type} inputMode={inputMode} placeholder={entryPlaceholder} maxLength={max}
          autoComplete="off" autoCapitalize={upper ? 'characters' : undefined}/>
      </div>}
    {error && <span className="field-error" id={id + '-error'}>{error}</span>}
    {focused && help && <small className="field-hint" id={id + '-hint'}>
      {example && <strong>Example</strong>}{example}{example && hint && ' · '}{hint}
    </small>}
    {action && <button className="field-action" type="button" onClick={() => onChange(action.value)}>
      <Sparkles size={13}/>{action.label}
    </button>}
    {matches.length > 0 && <div className={'field-suggestions' + (matches.some(item => item.details) ? ' detailed-suggestions' : '')}
      role="group" aria-label={label + ' suggestions'}>
      {matches.map(item => <button key={item.key || item.value} className="field-suggestion" type="button"
        onPointerDown={event => event.preventDefault()} onClick={() => {
          if (onSuggestion) onSuggestion(item);
          else onChange(item.value);
          document.getElementById(id)?.focus({ preventScroll: true });
          setFocused(false);
        }}>
        <span>{item.label}</span>{item.details && <small>{item.details}</small>}
      </button>)}
    </div>}
  </div>;
}

function PageHeading({ title, detail, children }) {
  return <div className="page-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{children}</div>;
}

function Section({ icon: Icon, title, detail, children }) {
  return <section className="panel form-panel">
    <div className="form-section-heading"><span className="square-icon"><Icon size={19}/></span>
      <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    </div>
    {children}
  </section>;
}

function Empty({ title, detail, icon: Icon = ClipboardList, children }) {
  return <div className="empty-state">
    <span className="empty-icon"><Icon size={25} strokeWidth={1.65}/></span><h3>{title}</h3><p>{detail}</p>{children}
  </div>;
}

function RecordsTable({ records, open, edit, remove, filtered, start, compact = false }) {
  if (!records.length) return <Empty
    title={filtered ? 'No matching bilties' : 'No bilties yet'}
    detail={filtered ? 'Try a different search or clear your filters.' : 'Your saved consignment notes will appear here.'}
    icon={filtered ? Search : ClipboardList}
  >
    {!filtered && !compact && <Button icon={Plus} variant="soft" onClick={start}>Create first bilty</Button>}
  </Empty>;
  return <div className="table-wrap">
    <table className={'records-table' + (compact ? ' compact' : '')}>
      <thead><tr><th>Docket / Date</th><th>Route</th><th>Consignor / Consignee</th>
        {!compact && <th>Truck number</th>}<th>Grand total</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{records.map(record => <tr key={record.id}>
        <td><button type="button" className="text-button docket-link" onClick={() => open(record)}>{record.docket}</button><small>{displayDate(record.date)}</small></td>
        <td><div className="record-route"><span>{record.from}</span><ArrowRight size={12}/><span>{record.to}</span></div></td>
        <td><strong>{record.consignor.name}</strong><small>{record.consignee.name}</small></td>
        {!compact && <td className="mobile-truck">{record.truck || '—'}</td>}
        <td className="record-total"><strong>{money(totals(record).total)}</strong></td>
        <td><div className="row-actions">
          <button type="button" className="icon-button" title="Preview PDF" aria-label={'Preview bilty ' + record.docket} onClick={() => open(record)}><Eye size={16}/></button>
          <button type="button" className="icon-button" title="Edit bilty" aria-label={'Edit bilty ' + record.docket} onClick={() => edit(record)}><Pencil size={15}/></button>
          {!compact && <button type="button" className="icon-button danger-icon" title="Delete bilty" aria-label={'Delete bilty ' + record.docket} onClick={() => remove(record)}><Trash2 size={15}/></button>}
        </div></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Overview({ state, navigate, start, view, edit }) {
  const stageRef = useRef(null);
  const draft = state.drafts[newKey];
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lastUpdate = -Infinity;
    const update = () => {
      const bounds = stage.getBoundingClientRect();
      const hero = stage.querySelector('.hero');
      const travel = Math.max(1, stage.offsetHeight - hero.offsetHeight);
      const stickyTop = parseFloat(getComputedStyle(hero).top) || 0;
      const progress = reduced.matches ? 1 : Math.max(0, Math.min(1, (stickyTop - bounds.top) / travel));
      stage.style.setProperty('--reveal', progress.toFixed(3));
      stage.style.setProperty('--card-y', (28 - progress * 28).toFixed(1) + 'px');
      stage.style.setProperty('--card-turn', (-38 + progress * 38).toFixed(1) + 'deg');
      stage.style.setProperty('--card-roll', (8 - progress * 8).toFixed(1) + 'deg');
      stage.style.setProperty('--card-opacity', (.76 + progress * .24).toFixed(3));
    };
    const schedule = () => {
      const now = performance.now();
      if (now - lastUpdate < 16) return;
      lastUpdate = now;
      update();
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', update);
    reduced.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', update);
      reduced.removeEventListener?.('change', update);
    };
  }, []);
  const stats = [
    [ClipboardList, 'Total bilties', state.records.length, 'lavender'],
    [CalendarDays, 'Today’s bilties', state.records.filter(record => record.date === today()).length, 'green'],
    [FileText, 'Next docket', draft?.docket || nextDocket(state), 'orange'],
  ];
  return <>
    <PageHeading title="Bilty Dashboard" detail={state.settings.name || 'Create a bilty or open a saved record.'}>
      <Button icon={DatabaseBackup} onClick={() => navigate('backup')}>Phone backup</Button>
    </PageHeading>
    <div className="cinematic-stage" ref={stageRef}>
    <section className="hero cinematic-hero">
      <div className="hero-content">
        <div className="hero-kicker"><Truck size={15}/>{draft ? 'Draft ' + draft.docket : 'NEW BILTY'}</div>
        <h2>{draft ? 'Pick up your draft' : 'Create a bilty'}</h2>
        <p>{draft ? 'Your entered details are ready to continue.' : 'Start with the route, sender and receiver.'}</p>
        <Button icon={draft ? Pencil : Plus} variant="hero-button" onClick={start}>{draft ? 'Resume draft' : 'New Bilty'}</Button>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="bilty-reveal"><div className="bilty-reveal-head"><Truck size={13}/><span>BILTY</span></div>
          <div className="bilty-reveal-route"><span/><span/></div><div className="bilty-reveal-line"/>
          <div className="bilty-reveal-line short"/><div className="bilty-reveal-stamp"><Check size={16}/></div></div>
        <div className="glass-drop hero-drop"><FileText size={59} strokeWidth={1.5}/></div>
        <div className="glass-drop check-drop"><Check size={22} strokeWidth={2.5}/></div>
        <div className="glass-drop small-drop"/>
        <div className="glass-drop tiny-drop"/>
      </div>
    </section>
    <span className="cinematic-progress" aria-hidden="true"/>
    </div>
    <div className="stats-stage"><section className="stat-grid" aria-label="Bilty totals">
      {stats.map(([Icon, label, value, theme]) => <div key={label} className="panel stat-card">
        <span className={'square-icon ' + theme}><Icon size={20} strokeWidth={1.8}/></span>
        <div><p>{label}</p><strong title={String(value)}>{value}</strong></div>
      </div>)}
    </section></div>
    <div className="overview-grid">
      <section className="panel recent-panel">
        <div className="panel-heading"><div><h2>Recent bilties</h2><p>Latest saved consignment notes</p></div>
          <Button icon={ArrowRight} className="icon-last" variant="quiet" onClick={() => navigate('records')}>View all</Button>
        </div>
        <RecordsTable records={state.records.slice(0, 4)} open={view} edit={edit} start={start} compact/>
      </section>
      <section className="panel quick-panel">
        <div className="panel-heading"><div><h2>More options</h2></div></div>
        <button className="quick-link" type="button" onClick={() => navigate('settings')}><span className="square-icon"><Building2 size={18}/></span>
          <span><strong>Company settings</strong><small>{state.settings.name || 'Set up your bilty header'}</small></span><ArrowRight size={16}/>
        </button>
        <button className="quick-link" type="button" onClick={() => navigate('backup')}><span className="square-icon green"><DatabaseBackup size={18}/></span>
          <span><strong>Backup & restore</strong><small>Save or restore a backup file</small></span><ArrowRight size={16}/>
        </button>
      </section>
    </div>
  </>;
}

function RecordsExport({ state, notify }) {
  const [period, setPeriod] = useState('1 day');
  const [range, setRange] = useState(() => reportRange('1 day'));
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState(0);
  const valid = !!range.start && !!range.end && range.start <= range.end;
  const selected = useMemo(() => valid ? state.records
    .filter(record => record.date >= range.start && record.date <= range.end)
    .sort((a, b) => a.date.localeCompare(b.date) || a.docket.localeCompare(b.docket, undefined, { numeric: true })) : [],
  [state.records, range, valid]);

  useEffect(() => { setPrepared(null); }, [range, state.records, state.settings]);

  function changeDate(key, value) {
    setPeriod('Custom');
    setRange(previous => ({ ...previous, [key]: value }));
  }

  async function prepare() {
    setBusy(true);
    setPages(0);
    try {
      const records = selected.map(record => ({ ...record, company: companyForBilty(record.company, state.settings) }));
      const blob = await makeBiltyReport(records, setPages);
      setPrepared({ blob, name: 'Bilties_' + range.start + '_to_' + range.end + '.pdf' });
    } catch (error) { notify(error.message || 'Could not prepare the PDF.', 'error'); }
    finally { setBusy(false); }
  }

  async function deliver(action) {
    setBusy(true);
    try {
      const message = await handleReport(action, prepared.blob, prepared.name);
      if (message) notify(message);
    } catch (error) { notify(error.message || 'Could not send the PDF.', 'error'); }
    finally { setBusy(false); }
  }

  return <div className="records-export"><Section icon={FileText} title="Export bilties">
    <div className="range-fields">
      <label className="field"><span>Period</span><select aria-label="Period" value={period} disabled={busy} onChange={event => {
        const next = event.target.value;
        setPeriod(next);
        if (next !== 'Custom') setRange(reportRange(next));
      }}>
        {['1 day', '1 week', '1 month', '6 months', '1 year', 'Custom'].map(option => <option key={option}>{option}</option>)}
      </select></label>
      <label className="field"><span>From date</span><input type="date" value={range.start} disabled={busy}
        onChange={event => changeDate('start', event.target.value)}/></label>
      <label className="field"><span>To date</span><input type="date" value={range.end} disabled={busy}
        onChange={event => changeDate('end', event.target.value)}/></label>
    </div>
    <div className="range-actions">
      <span role="status" className="form-hint">{!valid ? 'Enter a valid date range.' : !selected.length ? 'No saved bilties in this range.' :
        busy && !prepared ? 'Preparing ' + pages + ' of ' + selected.length + ' pages…' :
          selected.length + (selected.length === 1 ? ' bilty' : ' bilties') + (prepared ? ' ready to export' : '')}</span>
      {prepared ? <>
        <Button variant="primary" icon={ArrowDownToLine} disabled={busy} onClick={() => deliver('save')}>Download PDF</Button>
        <Button icon={Share2} disabled={busy} onClick={() => deliver('share')}>Share PDF</Button>
      </> : <Button variant="primary" icon={FileText} disabled={busy || !selected.length} onClick={prepare}>Prepare PDF</Button>}
    </div>
  </Section></div>;
}

function Records({ state, start, view, edit, remove, filter, setFilter, notify }) {
  const [query, date] = [filter.query.trim().toLowerCase(), filter.date];
  const results = state.records
    .filter(record => (!date || date === record.date) && (!query || [record.docket, '#' + record.docket, record.consignor.name,
      record.consignee.name, record.truck, record.from, record.to, record.date, displayDate(record.date)]
      .some(value => value?.toLowerCase().includes(query))))
    .sort((a, b) => a.docket.localeCompare(b.docket, undefined, { numeric: true }));
  return <>
    <PageHeading title="Bilty Records" detail="Find, edit and share your saved consignment notes.">
      <Button icon={Plus} variant="primary" onClick={start}>New Bilty</Button>
    </PageHeading>
    <RecordsExport state={state} notify={notify}/>
    <section className="panel records-panel">
      <div className="filter-bar">
        <label className="search-input"><Search size={18}/><span className="sr-only">Search bilties</span>
          <input placeholder="Search docket, party, route or truck…" value={filter.query}
            onChange={event => setFilter({ ...filter, query: event.target.value })}/>
        </label>
        <label className="date-filter"><span>Filter by date</span><input aria-label="Filter by date" type="date" value={filter.date}
          onChange={event => setFilter({ ...filter, date: event.target.value })}/></label>
        {(query || date) && <Button variant="quiet" onClick={() => setFilter({ query: '', date: '' })}>Clear</Button>}
      </div>
      <RecordsTable records={results} open={view} edit={edit} remove={remove} filtered={!!(query || date)} start={start}/>
      {results.length > 0 && <div className="table-footer">{results.length} {results.length === 1 ? 'bilty' : 'bilties'}</div>}
    </section>
  </>;
}

function CheckField({ label, value, onChange }) {
  return <label className="check-field"><input type="checkbox" checked={value} onChange={event => onChange(event.target.checked)}/><span>{label}</span></label>;
}

function PartyForm({ side, record, saved, update, errors }) {
  const title = side === 'consignor' ? 'Consignor' : 'Consignee';
  const current = record[side];
  const pinFromAddress = !current.pin && current.address?.match(/\b[1-9]\d{5}\b/)?.[0];
  const pick = party => update(side, { ...current, ...party });
  const options = useMemo(() => Object.fromEntries(['name', 'mobile', 'gstin'].map(key => [key,
    saved.filter(([, party]) => party[key]).map(([id, party]) => ({
      key: id, value: party[key], label: party.name, party,
      details: [party.city, key === 'mobile' ? party.mobile : party.gstin].filter(Boolean).join(' · '),
      aliases: key === 'mobile' ? [party.mobile.replace(/\D/g, '')] : [],
    })),
  ])), [saved]);
  const renderField = ([key, label, props]) => <Field key={key}
    {...props} name={side + '.' + key}
    label={title + (key === 'name' ? ' / ' + label : ' ' + label.toLowerCase())}
    value={current[key]} onChange={value => update(side, { ...current, [key]: value })}
    suggestions={options[key]} onSuggestion={item => pick(item.party)}
    example={key === 'name' ? (side === 'consignor' ? 'Mehta Industries' : 'Sharma Traders') : partyExamples[key]}
    hint={key === 'name' && saved.length > 0 ? 'Tap a saved match to fill the party details.' : undefined}
    action={key === 'pin' && pinFromAddress ? { label: 'Use PIN ' + pinFromAddress + ' from address', value: pinFromAddress } : undefined}
    error={errors[side + '.' + key]}/>;
  return <Section icon={Building2} title={title} detail={side === 'consignor' ? 'Sender’s contact and billing details' : 'Recipient’s contact and billing details'}>
    {saved.length > 0 && <div className="saved-party field"><label htmlFor={side + '-saved'}>Saved {side}</label>
      <div className="select-wrap"><select id={side + '-saved'} value="" onChange={event => {
        const match = saved.find(([id]) => id === event.target.value);
        if (match) pick(match[1]);
      }}><option value="">Select a saved {side}</option>
        {saved.map(([id, party]) => <option value={id} key={id}>{party.name}{party.city && ' · ' + party.city}{party.gstin && ' · ' + party.gstin}</option>)}</select><ChevronDown size={15}/></div>
    </div>}
    <div className="fields-grid">{partyFields.map(renderField)}</div>
  </Section>;
}

function Editor({ record, state, errors, step, setStep, update, review, back, draftFailed }) {
  const calculated = totals(record);
  useEffect(() => {
    const nav = document.querySelector('.steps');
    const selected = nav?.querySelector('.selected');
    if (nav && selected) nav.scrollTo({ left: selected.offsetLeft - nav.offsetLeft - (nav.clientWidth - selected.clientWidth) / 2, behavior: 'smooth' });
  }, [step]);
  const suggestions = useMemo(() => buildSuggestions(state.records), [state.records]);
  const field = (name, label, props = {}) => <Field {...props} key={name} name={name} label={label}
    example={props.type === 'date' ? dateLabel(today()) : shipmentExamples[name]}
    suggestions={props.suggestions || suggestions.fields[name]}
    value={record[name]} onChange={value => update(name, value)} error={errors[name]}/>;
  const route = [
    field('from', 'From location', { required: true,
      action: !record.from && record.consignor.city ? { label: 'Use consignor city', value: record.consignor.city } : undefined }),
    field('to', 'To location', { required: true,
      action: !record.to && record.consignee.city ? { label: 'Use consignee city', value: record.consignee.city } : undefined }),
  ];
  const partyForm = side => <PartyForm key={side} side={side} record={record} saved={suggestions.parties[side]}
    update={update} errors={errors}/>;
  const truck = () => field('truck', 'Lorry / truck number', { upper: true, max: 25 });
  return <>
    <button className="back-link" type="button" onClick={back}><ArrowLeft size={16}/> {record.id ? 'Back to records' : 'Back to overview'}</button>
    <PageHeading title={record.id ? 'Edit Bilty' : 'New Bilty'} detail="Fill each section, then preview the PDF."/>
    <nav className="steps" aria-label="Bilty form sections">
      {steps.map(([label, Icon], i) => <button type="button" key={label} className={i === step ? 'selected' : ''}
        aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><Icon size={17}/><span>{label}</span></button>)}
    </nav>
    <p className="mobile-step-label">Step {step + 1} of {steps.length} · {steps[step][0]}</p>
    <div className="editor-layout">
      <div className="form-stack">
        {step === 0 && <Section icon={MapPin} title="Shipment details" detail="Docket number, date and transport route">
          <div className="fields-grid">
            {field('date', 'Bilty date', { type: 'date', required: true })}
            {field('docket', 'Docket number', { max: 24, required: true, upper: true })}
            {route}
          </div>
        </Section>}
        {step === 1 && ['consignor', 'consignee'].map(partyForm)}
        {step === 2 && <>
          <Section icon={Package} title="Goods details" detail="Goods details will appear as shown on the bill.">
            <div className="as-per-bill"><span className="square-icon green"><FileCheck2 size={20}/></span>
              <div><strong>As Per Bill</strong><p>Packages, weight and description follow the bill.</p></div></div>
          </Section>
          <Section icon={ShieldCheck} title="Insurance details">
            <div className="fields-grid">
              {field('insuranceCompany', 'Insurance company', { max: 90 })}
              {field('policyNumber', 'Policy number', { max: 45 })}
              {field('insuranceDate', 'Insurance date', { type: 'date' })}
              {field('insuranceValue', 'Insurance value', { ...rupeeField, prefix: '₹' })}
            </div>
          </Section>
          <Section icon={Truck} title="Invoice and vehicle details">
            <div className="fields-grid">
              {field('invoice', 'Invoice number', { upper: true, max: 75 })}
              {field('size', 'Size', { max: 45 })}
              {field('invoiceValue', 'Invoice value', { ...rupeeField, prefix: '₹' })}
              {truck()}
              {field('taxPaidBy', 'Service tax paid by', { options: parties })}
              {field('selection', 'Transport / consignor / consignee', { options: parties })}
              {field('tin', 'TIN number', { upper: true, max: 35 })}
              {field('waybill', 'E-way bill number', { upper: true, max: 55 })}
            </div>
          </Section>
        </>}
        {step === 3 && <>
          <Section icon={ReceiptIndianRupee} title="Mode of payment" detail="Choose TO PAY if the receiver pays on delivery.">
            <fieldset className="mode-options"><legend className="sr-only">Mode of payment</legend>{modes.map(mode => <label key={mode} className={record.mode === mode ? 'selected' : ''}>
              <input type="radio" name="mode" value={mode} checked={record.mode === mode} onChange={() => update('mode', mode)}/>{mode}
            </label>)}</fieldset>
            {record.mode && <button type="button" className="text-button clear-mode" onClick={() => update('mode', '')}>Clear selection</button>}
            {record.mode === 'COD / DOD' && <div className="fields-grid cod-field">{field('codAmount', 'COD / DOD collection amount', { ...rupeeField, prefix: '₹' })}</div>}
          </Section>
          <Section icon={ReceiptIndianRupee} title="Charges" detail="Individual charges follow the bill.">
            <div className="as-per-bill"><span className="square-icon green"><FileCheck2 size={20}/></span>
              <div><strong>As Per Bill</strong><p>Enter only the total amount from the bill.</p></div></div>
            <div className="fields-grid bill-total-field"><Field name="billTotal" label="Total amount (₹)" full
              inputMode="decimal" prefix="₹" max={12} placeholder="Amount from the bill"
              value={Object.hasOwn(record, 'billTotal') ? record.billTotal : (calculated.total / 100).toFixed(2)}
              onChange={value => update('billTotal', value)} error={errors.billTotal}/></div>
            {!!calculated.total && <p className="total-words">{calculated.words}</p>}
            <div className="fields-grid">{field('instructions', 'Instructions', { full: true, area: true, max: 280 })}</div>
          </Section>
        </>}
        {step === 4 && <>
          <Section icon={FileCheck2} title="Carriage conditions" detail="Select the statements that apply to this shipment.">
            <div className="checks">{conditions.map(([key, label]) => <CheckField key={key} label={label} value={record[key]} onChange={value => update(key, value)}/>)}</div>
          </Section>
          <Section icon={ClipboardList} title="Receiving details" detail={record.company?.signature || state.settings.signature ?
            'The saved company signature is added to the booking staff box on the PDF.' : 'Upload a company signature in Company Settings to include it on PDFs.'}>
            <div className="checks"><CheckField label="Received material in good condition" value={record.goodCondition} onChange={value => update('goodCondition', value)}/></div>
            <div className="fields-grid">
              {field('receiver', 'Receiver’s name', { full: true, max: 100 })}
              {field('receivedDate', 'Received date', { type: 'date' })}
              {field('receivedTime', 'Received time', { type: 'time' })}
            </div>
          </Section>
        </>}
        <div className="form-actions">
          {step > 0 ? <Button icon={ArrowLeft} onClick={() => setStep(step - 1)}>Previous</Button> :
            <Button variant="quiet" onClick={back}>Close</Button>}
          <div>{step < steps.length - 1 ?
            <Button variant="primary" onClick={() => setStep(step + 1)}>Next · {steps[step + 1][0]} <ArrowRight size={16}/></Button> :
            <Button icon={Eye} variant="primary" onClick={review}>Preview PDF</Button>}</div>
        </div>
      </div>
      <aside className="panel form-summary">
        <div className="form-section-heading"><span className="square-icon"><FileText size={19}/></span><div><h2>Bilty summary</h2><p>{draftFailed ? 'Draft could not be saved' : 'Changes saved as a draft'}</p></div></div>
        <dl><div><dt>Docket</dt><dd>{record.docket || '—'}</dd></div>
          <div><dt>Date</dt><dd>{displayDate(record.date)}</dd></div>
          <div><dt>From</dt><dd>{record.from || '—'}</dd></div>
          <div><dt>To</dt><dd>{record.to || '—'}</dd></div>
          <div><dt>Payment</dt><dd>{record.mode || '—'}</dd></div>
          <div className="summary-total"><dt>Grand total</dt><dd>{money(calculated.total)}</dd></div>
        </dl>
      </aside>
    </div>
  </>;
}

const companyFields = [
  ['name', 'Company name', { required: true, full: true, example: 'ABC Transport' }],
  ['tagline', 'Company tagline', { example: 'Fleet owner & transport contractor', max: 100 }],
  ['heading', 'Optional top heading', { example: 'जय कालका माँ', max: 70 }],
  ['gstin', 'GSTIN', { upper: true, max: 15, example: partyExamples.gstin }],
  ['pan', 'PAN number', { upper: true, max: 10, example: 'ABCDE1234F' }],
  ['address', 'Office address', { full: true, area: true, max: 240, example: 'Plot 18, Sector 7, Faridabad 121001' }],
  ['email', 'Email address', { type: 'email', max: 95, example: 'dispatch@example.com' }],
  ['start', 'Starting docket number', { inputMode: 'numeric', required: true, max: 14, example: '0001' }],
  ['mobile1', 'Mobile number 1', { inputMode: 'tel', max: 20, example: partyExamples.mobile }],
  ['mobile2', 'Mobile number 2', { inputMode: 'tel', max: 20, example: '97xxxxxx20' }],
  ['mobile3', 'Mobile number 3 (optional)', { inputMode: 'tel', max: 20, example: '96xxxxxx30' }],
];

function ImageSetting({ title, detail, image, name, loading, onPick, onRemove, icon: Icon }) {
  return <Section icon={Icon} title={title} detail={detail}>
    <div className={'logo-preview' + (name === 'signature' ? ' signature-preview' : '')}>
      {image ? <img src={image} alt={title}/> : <><Icon size={28}/><span>No {name} uploaded</span></>}
    </div>
    <div className="logo-actions">
      <label className="button secondary file-button"><Upload size={16}/>{loading === name ? 'Opening…' : 'Choose ' + name}
        <input type="file" accept="image/*" aria-label={'Choose ' + name} onChange={onPick} disabled={!!loading}/></label>
      {image && <Button variant="quiet" onClick={onRemove} aria-label={'Remove ' + name}>Remove</Button>}
    </div>
  </Section>;
}

function Settings({ settings, save, notify, next }) {
  const [form, setForm] = useState(settings);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState('');
  const update = (key, value) => {
    setForm(previous => ({ ...previous, [key]: value }));
    setErrors(previous => ({ ...previous, [key]: '' }));
  };
  async function pickImage(name, event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setLoading(name);
    try { update(name, await prepareCompanyImage(file, name === 'signature')); }
    catch (error) { notify(error.message, 'error'); }
    finally { setLoading(''); }
  }
  function submit(event) {
    event.preventDefault();
    const clean = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]));
    const issues = companyErrors(clean);
    setErrors(issues);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() => document.getElementById('input-' + Object.keys(issues)[0])?.focus());
      return;
    }
    if (save(clean)) setForm(clean);
  }
  return <>
    <PageHeading title="Company Settings" detail="Set your company details, logo and signature for PDF bilties."/>
    <form className="settings-layout" onSubmit={submit} noValidate>
      <div className="form-stack">
        <Section icon={Building2} title="Company details">
          <div className="fields-grid">{companyFields.map(([key, label, props]) => <Field key={key} {...props} name={key} label={label} value={form[key]}
            onChange={value => update(key, value)} error={errors[key]}/>)}</div>
          <p className="form-hint">Next available docket: <strong>{next}</strong></p>
        </Section>
        <Section icon={FileCheck2} title="Bilty terms and conditions">
          <Field name="terms" label="Terms and conditions" value={form.terms} onChange={value => update('terms', value)}
            area max={420} example="Freight is payable as agreed at delivery."/>
        </Section>
      </div>
      <div className="form-stack company-images">
        <ImageSetting title="Company logo" detail="Appears on the left of the bilty header." icon={ImagePlus}
          name="logo" image={form.logo} loading={loading} onPick={event => pickImage('logo', event)} onRemove={() => update('logo', '')}/>
        <ImageSetting title="Company signature" detail="Save a photo or PNG of your signature. It appears automatically in the booking staff box on PDFs." icon={Pencil}
          name="signature" image={form.signature} loading={loading} onPick={event => pickImage('signature', event)} onRemove={() => update('signature', '')}/>
      </div>
      <div className="settings-actions">
        <Button variant="quiet" disabled={!!loading} onClick={() => { setForm(settings); setErrors({}); }}>Reset changes</Button>
        <button className="button primary" type="submit" disabled={!!loading}><Check size={17}/>Save settings</button>
      </div>
    </form>
  </>;
}

function Backup({ state, notify, confirm, restore }) {
  const [loading, setLoading] = useState(false);

  function reviewBackup(raw) {
    const backup = readBackup(raw, state);
    confirm({
      title: 'Restore this backup?',
      detail: 'This imports ' + backup.records.length + ' saved ' + (backup.records.length === 1 ? 'bilty' : 'bilties') +
        ' and applies the backup’s company settings. Existing bilties with the same docket are kept.',
      action: 'Restore backup',
      run: () => restore(backup),
    });
  }

  async function exportFile() {
    const name = 'Bilty_Backup_' + today() + '.json';
    try {
      const raw = exportBackup(state);
      if (isAndroid) {
        const error = window.BiltyAndroid.exportBackup(name, raw);
        if (error) throw Error(error);
      } else {
        download(new Blob([raw], { type: 'application/json' }), name);
        notify('Backup downloaded.');
      }
    } catch (error) { notify(error.message, 'error'); }
  }
  async function importFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setLoading(true);
    try {
      if (file.size > 32_000_000) throw Error('Choose a JSON backup up to 32 MB.');
      reviewBackup(await file.text());
    } catch (error) { notify(error.message, 'error'); }
    finally { setLoading(false); }
  }
  return <>
    <PageHeading title="Backup & Restore" detail="Save a copy in your phone storage or restore a saved file."/>
    <div className="backup-grid">
      <Section icon={ArrowDownToLine} title="Export a backup" detail="Save your company profile, signature image and all saved bilties in one JSON file.">
        <div className="backup-summary"><Folder size={17}/><span>{state.records.length} saved {state.records.length === 1 ? 'bilty' : 'bilties'}</span></div>
        <Button icon={ArrowDownToLine} variant="primary" onClick={exportFile}>Export backup</Button>
      </Section>
      <Section icon={Upload} title="Restore a backup" detail="Import a JSON backup from Transport Bilty Maker. You can regenerate PDFs from restored records.">
        <label className="button secondary file-button"><Upload size={17}/>{loading ? 'Opening…' : 'Choose backup file'}
          <input type="file" accept=".json,application/json" onChange={importFile} disabled={loading}/></label>
      </Section>
    </div>
    <div className="info-banner"><ShieldCheck size={20}/><p>Records stay in this phone’s app storage. Save a backup in Downloads before uninstalling or changing phones.</p></div>
  </>;
}

function Preview({ data, back, edit, save, notify, busy, setBusy }) {
  const [pdf, setPdf] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const paper = useRef(null);
  const { record, pending, document } = data;
  useEffect(() => {
    let current = true;
    setError('');
    setPdf(null);
    (async () => {
      try {
        const canvas = document || await renderBilty(record);
        const blob = await makePdf(canvas);
        if (!current) return;
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'A4 landscape bilty for docket ' + record.docket);
        paper.current?.replaceChildren(canvas);
        setPdf(blob);
      } catch (failure) {
        if (current) setError(failure.message);
      }
    })();
    return () => { current = false; };
  }, [record, document, attempt]);

  const disabled = !pdf || busy;
  async function perform(action) {
    if (disabled) return;
    setBusy(true);
    try {
      if (pending && !save(record)) return;
      const name = fileName(record.docket);
      if (action === 'cache') {
        if (isAndroid) await handlePdf(action, pdf, name);
        notify('Bilty saved.');
      } else {
        const result = await handlePdf(action, pdf, name);
        if (result) notify(result);
      }
    } catch (failure) { notify(failure.message, 'error'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="back-link" onClick={back}><ArrowLeft size={16}/> {pending ? 'Back to form' : 'Back to records'}</button>
    <PageHeading title="PDF Preview" detail={'Docket ' + record.docket + ' · ' + displayDate(record.date)}>
      <Button icon={Pencil} onClick={edit}>{pending ? 'Back to form' : 'Edit bilty'}</Button>
    </PageHeading>
    <div className="preview-layout">
      <section className="preview-stage" aria-label="PDF page preview">
        {pdf && <div className="preview-controls">
          <Button variant="secondary" icon={Search} aria-pressed={zoomed} aria-controls="bilty-sheet"
            onClick={() => setZoomed(value => !value)}>{zoomed ? 'Fit page' : 'Zoom in'}</Button>
        </div>}
        {!pdf && <div className="preview-loading">{error ? <>
          <strong>Could not prepare the PDF</strong><p>{error}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button>
        </> : <p role="status">Preparing the A4 page…</p>}</div>}
        <div className="preview-scroll" id="bilty-sheet" tabIndex={zoomed ? 0 : undefined} aria-label={zoomed ? 'Scrollable bilty page' : undefined}>
          <div className={'paper-preview' + (zoomed ? ' is-zoomed' : '')} ref={paper}/>
        </div>
      </section>
      <aside className="panel preview-tools">
        <div className="form-section-heading"><span className="square-icon"><FileText size={19}/></span>
          <div><h2>Bilty PDF</h2><p>A4 landscape · One page</p></div></div>
        {pending && <Button icon={Check} variant="primary" onClick={() => perform('cache')} disabled={disabled}>Save Bilty</Button>}
        <Button icon={ArrowDownToLine} variant={pending ? 'secondary' : 'primary'} onClick={() => perform('save')} disabled={disabled}>Save PDF</Button>
        <Button icon={Share2} onClick={() => perform('share')} disabled={disabled}>Share PDF</Button>
        <Button icon={MessageCircle} variant="whatsapp" onClick={() => perform('whatsapp')} disabled={disabled}>WhatsApp Share</Button>
        <p className="privacy-note"><ShieldCheck size={16}/>Only the bilty PDF is shared.</p>
      </aside>
    </div>
  </>;
}

function ConfirmDialog({ confirm, close }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    if (confirm && !element.open) element.showModal();
    if (!confirm && element.open) element.close();
  }, [confirm]);
  return <dialog ref={dialog} className="confirm-dialog" onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="dialog-title">
    {confirm && <>
      <h2 id="dialog-title">{confirm.title}</h2><p>{confirm.detail}</p>
      <div className="dialog-actions"><Button onClick={close}>Cancel</Button>
        <Button variant={confirm.danger ? 'danger' : 'primary'} onClick={() => { close(); confirm.run(); }}>{confirm.action}</Button></div>
    </>}
  </dialog>;
}

function App() {
  const [loaded] = useState(() => {
    try { return { state: loadState(), error: false }; }
    catch { return { state: initialState, error: true }; }
  });
  const [state, setState] = useState(loaded.state);
  const [storageIssue, setStorageIssue] = useState(loaded.error);
  const [page, setPage] = useState('home');
  const [record, setRecord] = useState(null);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState({ query: '', date: '' });
  const [toast, setToast] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [draftFailed, setDraftFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const timer = useRef(null);

  function notify(message, kind = 'success') {
    if (!message) return;
    clearTimeout(timer.current);
    setToast({ message, kind });
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 6200 : 4500);
  }
  function navigate(next) {
    setPage(next);
    window.scrollTo(0, 0);
  }
  function commit(next, recovery = false) {
    if (storageIssue && !recovery) {
      notify('Local data could not be opened. Restore a backup to continue.', 'error');
      return false;
    }
    try {
      persist(next);
      setState(next);
      if (recovery) setStorageIssue(false);
    } catch (error) {
      notify(error.message || 'Could not save data on this device.', 'error');
      return false;
    }
    return true;
  }
  function goStep(index) {
    setStep(index);
    window.scrollTo(0, 0);
  }
  function openEditor(existing = null) {
    const savedDraft = state.drafts[existing?.id || newKey];
    const base = savedDraft || existing || blankRecord(state);
    setRecord(base);
    setDraftFailed(false);
    setErrors({});
    goStep(0);
    navigate('editor');
  }
  function applyDraft(updates) {
    const updated = { ...record, ...updates };
    setRecord(updated);
    setErrors(previous => Object.fromEntries(Object.entries(previous).filter(([name]) => !Object.hasOwn(updates, name.split('.')[0]))));
    const saved = commit({ ...state, drafts: { ...state.drafts, [record.id || newKey]: updated } });
    setDraftFailed(!saved);
    return saved;
  }
  async function review() {
    if (reviewing) return;
    const clean = Object.fromEntries(Object.entries(record).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]));
    for (const name of ['consignor', 'consignee']) {
      clean[name] = Object.fromEntries(Object.entries(clean[name]).map(([key, value]) => [key, value.trim()]));
    }
    const issues = recordErrors(clean);
    if (state.records.some(item => item.id !== clean.id && docketKey(item.docket) === docketKey(clean.docket))) {
      issues.docket = 'This docket already exists. Try ' + nextDocket(state) + ' or enter a different number.';
    }
    const first = Object.keys(issues)[0];
    if (first) {
      setErrors(issues);
      const destination = first.includes('.') ? 1 : ['date', 'docket', 'from', 'to'].includes(first) ? 0 :
        ['insuranceDate', 'insuranceValue', 'invoiceValue'].includes(first) ? 2 : first === 'receivedDate' ? 4 : 3;
      goStep(destination);
      requestAnimationFrame(() => document.getElementById('input-' + first)?.focus());
      notify('Check the highlighted field before previewing the PDF.', 'error');
      return;
    }
    setReviewing(true);
    try {
      const snapshot = { ...clean, company: companyForBilty(clean.company, state.settings) };
      const sheet = await renderBilty(snapshot);
      setPreview({ record: snapshot, pending: true, document: sheet });
      navigate('preview');
    } catch (error) { notify(error.message, 'error'); }
    finally { setReviewing(false); }
  }
  function showBilty(item) {
    setPreview({ record: { ...item, company: companyForBilty(item.company, state.settings) }, pending: false });
    navigate('preview');
  }
  function saveRecord(item) {
    const id = item.id || globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const saved = { ...item, id };
    const drafts = { ...state.drafts };
    delete drafts[item.id || newKey];
    const numeric = /^\d{1,14}$/.test(saved.docket) ? Number(saved.docket) : 0;
    const records = item.id ? state.records.map(record => record.id === id ? saved : record) : [saved, ...state.records];
    if (!commit({ ...state, records, drafts, counter: Math.max(state.counter, numeric) })) return false;
    setRecord(saved);
    setPreview(previous => ({ ...previous, record: saved, pending: false }));
    return true;
  }
  function deleteRecord(item) {
    setDialog({
      title: 'Delete bilty ' + item.docket + '?',
      detail: 'This removes the saved bilty and its draft from this app. PDF copies you already saved or sent can still be opened.',
      action: 'Delete bilty', danger: true,
      run: () => {
        const drafts = { ...state.drafts };
        delete drafts[item.id];
        if (commit({ ...state, drafts, records: state.records.filter(record => record.id !== item.id) })) notify('Bilty deleted.');
      },
    });
  }
  function restore(backup) {
    const seen = new Set(state.records.map(item => docketKey(item.docket)));
    const ids = new Set(state.records.map(item => item.id));
    const incoming = backup.records.filter(item => !seen.has(docketKey(item.docket)) && !ids.has(item.id));
    const restored = commit({
      ...state, records: [...incoming, ...state.records], settings: backup.settings,
      counter: Math.max(state.counter, backup.counter),
    }, true);
    if (restored) notify('Backup restored. ' + incoming.length + ' added, ' + (backup.records.length - incoming.length) + ' already present.');
    return restored;
  }
  function back() {
    if (dialog) { setDialog(null); return true; }
    if (page === 'preview') { if (!busy) navigate(preview.pending ? 'editor' : 'records'); return true; }
    if (page === 'editor') { navigate(record.id ? 'records' : 'home'); return true; }
    if (page !== 'home') { navigate('home'); return true; }
    return false;
  }
  useEffect(() => {
    window.biltyBack = back;
    return () => { delete window.biltyBack; };
  });
  const active = page === 'editor' || page === 'preview' ? 'records' : page;

  const navButtons = compact => navigation.map(([target, label, Icon, mobileLabel]) => <button key={target} type="button"
    className={active === target ? 'nav-item active' : 'nav-item'} aria-current={active === target ? 'page' : undefined}
    onClick={() => navigate(target)}><Icon size={19} strokeWidth={1.9}/><span>{compact ? mobileLabel : label}</span></button>);
  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" type="button" onClick={() => navigate('home')}><span className="brand-mark"><Truck size={22} strokeWidth={2}/></span>
        <span><strong>Bilty Maker</strong><small>Transport workspace</small></span>
      </button>
      <nav className="side-navigation" aria-label="Main navigation">{navButtons(false)}</nav>
      <div className="sidebar-footer"><span className="square-icon"><ShieldCheck size={17}/></span><div><strong>Private workspace</strong><small>Data stays on this device</small></div></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="brand mobile-brand" type="button" onClick={() => navigate('home')}><span className="brand-mark"><Truck size={20}/></span><strong>Bilty Maker</strong></button>
        <span className="top-title">Transport Bilty Maker</span>
        <span className="today"><CalendarDays size={16}/>{displayDate(today())}</span>
      </header>
      <main className="content">
        {storageIssue && <div className="info-banner error-banner"><ShieldCheck size={19}/><p>Local records could not be opened. Use Backup & Restore to recover from a saved backup.</p></div>}
        {page === 'home' && <Overview state={state} navigate={navigate} start={() => openEditor()}
          view={showBilty} edit={openEditor}/>}
        {page === 'records' && <Records state={state} filter={filter} setFilter={setFilter} start={() => openEditor()} view={showBilty} edit={openEditor} remove={deleteRecord} notify={notify}/>}
        {page === 'editor' && <Editor record={record} state={state} errors={errors} step={step} setStep={goStep}
          update={(key, value) => applyDraft({ [key]: value })} review={review} back={back} draftFailed={draftFailed}/>}
        {page === 'preview' && <Preview data={preview} back={back} edit={() => preview.pending ? back() : openEditor(preview.record)}
          save={saveRecord} notify={notify} busy={busy} setBusy={setBusy}/>}
        {page === 'settings' && <Settings settings={state.settings} next={nextDocket(state)} notify={notify} save={settings => {
          const draft = state.drafts[newKey];
          const next = { ...state, settings };
          if (draft && draft.docket === nextDocket(state)) next.drafts = { ...state.drafts, [newKey]: { ...draft, docket: nextDocket(next) } };
          if (!commit(next)) return false;
          notify('Company settings saved.');
          return true;
        }}/>}
        {page === 'backup' && <Backup state={state} notify={notify} confirm={setDialog} restore={restore}/>}
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">{navButtons(true)}</nav>
    {toast && <div key={toast.message} className={'toast ' + toast.kind} role={toast.kind === 'error' ? 'alert' : 'status'}>
      {toast.kind === 'success' ? <Check size={18}/> : <ShieldCheck size={18}/>}<span>{toast.message}</span>
      <button type="button" className="icon-button" aria-label="Dismiss message" onClick={() => setToast(null)}><X size={17}/></button>
    </div>}
    <ConfirmDialog confirm={dialog} close={() => setDialog(null)}/>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
