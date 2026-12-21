// Korea Standard Time is UTC+9 all year, independent of the Mac's timezone.
const minute = 60000;
const offset = 540 * minute;
const minutes = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
export function schedule(policy, rows, now = Date.now()) {
  const day = new Date(now + offset).toISOString().slice(0,10);
  const start = Date.parse(day+'T00:00:00+09:00');
  const m = (now-start)/minute;
  const slots = policy.slots_kst;
  const currentAt = time => slots.findLast(s => minutes(s)<=time);
  const current = m<minutes(policy.close_kst) ? currentAt(m) : null;
  const next = slots.find(s => minutes(s)>m);
  const today = rows.filter(r=>Date.parse(r.published_at)>=start && Date.parse(r.published_at)<start+86400000);
  const filled = new Set();
  let extra=0, regular=0;
  for(const row of today){
    const key = row.slot || currentAt((Date.parse(row.published_at)-start)/minute);
    if(key==='breaking') extra++;
    else {regular++;if(key) filled.add(key);}
  }
  const last = Math.max(-Infinity,...rows.map(r=>Date.parse(r.published_at)));
  const gap = Math.max(0, Math.ceil((last+policy.min_gap_minutes*minute-now)/1000));
  const full=today.length>=policy.max_posts_per_day;
  const due = !full && regular<slots.length && current && !filled.has(current) ? current : null;
  const upcoming=next && minutes(next)-m<=policy.prepare_minutes ? next : null;
  const target=due || (!full && regular<slots.length && upcoming) || null;
  const canExtra=!full && extra<policy.max_breaking_extra;
  const label = target || next;
  const index = slots.indexOf(label);
  return {day,regular,extra,gap,full,due,target,next:next||slots[0],canExtra,
    topic:index<0?null:policy.topics[index]};
}
export function dispatch(state, urgent){
  if(state.gap || state.full) return null;
  // A breaking story can fill a due regular slot, never the reverse.
  return state.due || (urgent && state.canExtra ? 'breaking' : null);
}
