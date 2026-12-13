/* RigLedger IFTA calculator.
   The first module is DOM-free: computeIfta() is the fleet-MPG method from the Owner-Operator Business Workbook,
   plus the page's input rules (parseAmount), its headline (summarize) and its reading of Kit's reply (kitResult).
   The parity harness (rigledger/harness/ifta_calc_parity.py) runs computeIfta under Node against the Python model it
   mirrors (harness/models/trucking.py, ifta()); rigledger/harness/ifta_calc_page.test.js covers the rest.
   The math is worked the way the IFTA return form does (TX Form 56-102, NY IFTA-101-I): whole miles and gallons,
   fleet MPG rounded once to two decimals, whole taxable gallons, tax and surcharge to the cent, totals adding the
   rounded lines.
   Browser: window.RigLedgerIfta. Node: require("./ifta-calc.js"). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RigLedgerIfta = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MAX_AMOUNT = 1000000;
  // Digits with an optional decimal point. Thousands commas only in full groups of three: 6,500 yes, 6,5 no.
  var PLAIN = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?$|^\.\d+$/;
  var MPG_LOW = 3, MPG_HIGH = 15;
  var LINE_NAMES = { miles: "Miles", gallons: "Tax-paid gallons" };
  var TOTAL_NAMES = { miles: "Total miles", gallons: "Total gallons" };

  var money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var dec2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function cents(x) { return Math.abs(x) < 0.005 ? 0 : x; } // no "-$0.00"
  function usd(x) { return money.format(cents(x)); }

  /* x rounded to `places` decimals, as a whole count of those units (units(1.365, 2) is 137), half away from zero
     (a credit rounds like an amount due), as Excel's ROUND(x, places) does. |x| is read at 15 significant digits
     first, as Excel reads a double, so float noise can't flip a half: 13 x 0.105 is 1.365 on paper but 1.36499...
     as a double, and 10010 / 2000 is 5.00499.... The second read undoes the float error of the scaling.
     Twin of units() in the Python model (rigledger harness/models/trucking.py). */
  function units(x, places) {
    var scale = Math.pow(10, places || 0);
    var d = Number(Math.abs(x).toPrecision(15));
    var c = Math.round(Number((d * scale).toPrecision(15)));
    return x < 0 && c ? -c : c;
  }
  function toCents(x) { return units(x, 2); }

  function blank(v) {
    return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  }

  /* A typed amount (or a number) -> {value} or {error}; blank is 0. The error reads after the field's name
     ("Miles can't be negative."). Plain numbers only, so 1e3, 0x10 and 6,5 are refused instead of being read as
     1000, 16 and 65. */
  function parseAmount(v) {
    if (blank(v)) return { value: 0 };
    var n;
    if (typeof v === "number") n = v;
    else {
      var s = String(v).trim(), neg = s.charAt(0) === "-";
      if (neg) s = s.slice(1).trim();
      if (!PLAIN.test(s)) {
        return { error: /^\d+,\d{1,2}$/.test(s) ? "need a period for decimals, like 6.5." : "must be digits only, like 6500 or 6,500." };
      }
      n = Number(s.replace(/,/g, ""));
      if (neg && n) n = -n;
    }
    if (!isFinite(n)) return { error: "must be a number." };
    if (n < 0) return { error: "can't be negative." };
    if (n > MAX_AMOUNT) return { error: "can't be over 1,000,000. Check the number." };
    return { value: n };
  }

  function checkAmount(v, where, field, errors) {
    var p = parseAmount(v);
    if (p.error === undefined) return p.value;
    errors.push({ row: where, field: field, message: (where === "totals" ? TOTAL_NAMES : LINE_NAMES)[field] + " " + p.error });
    return 0;
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ISO [from, to] windows as the return and the error text name them: "Oct 1-3", "Oct 4-Dec 31", "Dec 31", joined
     with ", ". Twin of date_label() in the Python model. */
  function dateLabel(windows) {
    function md(iso) { return MONTHS[+iso.slice(5, 7) - 1] + " " + (+iso.slice(8, 10)); }
    return windows.map(function (w) {
      var a = w[0], b = w[1];
      return a === b ? md(a) : a.slice(0, 7) === b.slice(0, 7) ? md(a) + "-" + (+b.slice(8, 10)) : md(a) + "-" + md(b);
    }).join(", ");
  }

  /* One entry per rates row, in rates order: {code, name, froms, to, susp, suspended, second, lines}. A code with no
     periods has one flat line. A code with periods gets one line per distinct taxable (diesel, surcharge), in date
     order: its first line is keyed by the code, later ones CODE@from of their first taxable period. Suspended periods
     are never a line (their slots are `susp`, their window text goes on the first line). A code with no taxable
     period still has one empty line, carrying its flat rate. A line's `slots` are the "CODE@from" keys whose whole
     miles and gallons add up to it. Twin of _layout() in the Python model. */
  function layoutOf(list) {
    return list.map(function (r) {
      var ps = r.periods, info = { code: r.code, name: r.name, froms: [], to: {}, susp: [], suspended: "", second: null };
      if (!ps || !ps.length) {
        info.lines = [{ key: r.code, code: r.code, name: r.name, label: "", suspended: "", diesel: r.diesel,
          surcharge: r.surcharge, periods: [], slots: [r.code] }];
        return info;
      }
      var groups = [], susp = [];
      ps.forEach(function (p) {
        info.froms.push(p.from);
        info.to[p.from] = p.to;
        if (p.taxable === false) { susp.push([p.from, p.to]); info.susp.push(r.code + "@" + p.from); return; }
        var g = groups.filter(function (x) { return x.diesel === p.diesel && x.surcharge === p.surcharge; })[0];
        if (!g) groups.push(g = { diesel: p.diesel, surcharge: p.surcharge, wins: [] });
        g.wins.push([p.from, p.to]);
      });
      info.lines = groups.map(function (g, i) {
        return { key: i ? r.code + "@" + g.wins[0][0] : r.code, code: r.code, name: r.name, label: dateLabel(g.wins),
          suspended: "", diesel: g.diesel, surcharge: g.surcharge,
          periods: g.wins.map(function (w) { return w[0]; }),
          slots: g.wins.map(function (w) { return r.code + "@" + w[0]; }) };
      });
      if (!info.lines.length) {
        info.lines.push({ key: r.code, code: r.code, name: r.name, label: "", suspended: "", diesel: ps[0].diesel,
          surcharge: ps[0].surcharge, periods: [], slots: [] });
      }
      info.suspended = info.lines[0].suspended = dateLabel(susp);
      info.second = ps.length > 1 ? ps[1].from : null;
      return info;
    });
  }

  /* The lines of the return, in rates order and then date order:
     [{key, code, name, label, suspended, diesel, surcharge, periods: [from...]}]. `periods` are the from-dates of the
     line's taxable periods; `suspended` is the code's suspended window text, on its first line only. Twin of
     return_lines() in the Python model. */
  function returnLines(rates) {
    var out = [];
    layoutOf(Array.isArray(rates) ? rates : rates.rows).forEach(function (info) {
      info.lines.forEach(function (l) {
        out.push({ key: l.key, code: l.code, name: l.name, label: l.label, suspended: l.suspended, diesel: l.diesel,
          surcharge: l.surcharge, periods: l.periods.slice() });
      });
    });
    return out;
  }

  function noPeriodMessage(info) {
    return info.name + (info.suspended ? "'s fuel tax was suspended " + info.suspended + "."
      : "'s rate changed " + dateLabel([[info.second, info.second]]) + ".") + " Enter its miles and gallons for each date range.";
  }

  /* rates:  the ifta-rates.json object (or its rows array): [{code, name, diesel, surcharge, periods?}]
     rows:   [{code, period?, miles, gallons}], one per line the driver typed; amounts are numbers or typed text, blank
             is 0. `period` is the `from` date of one of the code's rate periods: required, with a non-zero amount,
             for a code that has periods (a blank one is ignored), refused for a code that has none.
     totals: optional {miles, gallons}; a blank field means "add up the rows" (an override covers non-IFTA miles,
             exempt miles and fuel bought without the tax)
     Returns {ok, errors, warnings, lines, totalMiles, totalGallons, fleetMpg, taxTotal, surchargeTotal, netTotal,
     jurisdictions}. `lines` are the return's lines that have miles, gallons or non-taxable amounts, in order of each
     code's first row and then by date: {key, code, name, label, suspended, miles, gallons, nontaxableMiles,
     nontaxableGallons, rate, surchargeRate, taxable, netGallons, tax, surcharge, total}. Miles and gallons are made
     whole per (code, period) and a line is the sum of its whole periods. Miles and gallons of a suspended period
     count in the fleet totals and MPG, and are reported on the code's first line as nontaxableMiles/Gallons; they
     are never priced. Each line's tax and surcharge are whole cents and every total is the sum of its lines' cents,
     so the shown lines always add up to the shown totals. Negative totals are credits. Rows with no jurisdiction and
     no amounts are skipped, and a jurisdiction with no miles or gallons isn't counted. A state (and period) typed on
     two lines is added together before rounding, as the return has one line for each, and a warning says so. */
  function computeIfta(rates, rows, totals) {
    var list = Array.isArray(rates) ? rates : rates.rows;
    var byCode = {};
    layoutOf(list).forEach(function (info) { byCode[info.code] = info; });
    totals = totals || {};

    var errors = [], warnings = [], slots = {}, slotOrder = [], codeOrder = [], twice = [];
    var typedMiles = 0, typedGallons = 0; // as typed, to check a typed total against
    rows.forEach(function (row, i) {
      var miles = checkAmount(row.miles, i, "miles", errors);
      var gallons = checkAmount(row.gallons, i, "gallons", errors);
      var info = byCode[row.code], slot = null, from = blank(row.period) ? "" : String(row.period).trim();
      if (blank(row.code)) {
        if (miles || gallons) errors.push({ row: i, field: "code", message: "Pick a state or province." });
      } else if (!info) {
        errors.push({ row: i, field: "code", message: "Unknown jurisdiction " + row.code + "." });
      } else if (from) {
        if (info.froms.indexOf(from) < 0) {
          errors.push({ row: i, field: "period", message: "Unknown date range " + from + " for " + info.name + "." });
        } else slot = row.code + "@" + from;
      } else if (info.froms.length) { // no date range for a code that has them: an error only if it holds an amount
        if (miles || gallons) errors.push({ row: i, field: "period", message: noPeriodMessage(info) });
      } else slot = row.code;
      if (slot) {
        if (!slots[slot]) {
          slots[slot] = { code: row.code, miles: 0, gallons: 0 };
          slotOrder.push(slot);
          if (codeOrder.indexOf(row.code) < 0) codeOrder.push(row.code);
        } else if (twice.indexOf(slot) < 0) twice.push(slot); // the same state again: added to its first line, rounded once below
        slots[slot].miles += miles;
        slots[slot].gallons += gallons;
      }
      typedMiles += miles;
      typedGallons += gallons;
    });
    var overrideMiles = !blank(totals.miles), overrideGallons = !blank(totals.gallons);
    var tmOver = checkAmount(totals.miles, "totals", "miles", errors);
    var tgOver = checkAmount(totals.gallons, "totals", "gallons", errors);
    if (errors.length) return { ok: false, errors: errors, warnings: warnings };

    var sumMiles = 0, sumGallons = 0, codes = {};
    slotOrder.forEach(function (k) {
      var r = slots[k];
      r.miles = units(r.miles); // whole miles and gallons, per (code, period)
      r.gallons = units(r.gallons);
      sumMiles += r.miles;
      sumGallons += r.gallons;
      if (r.miles || r.gallons) codes[r.code] = true;
    });
    var tm = overrideMiles ? units(tmOver) : sumMiles;
    var tg = overrideGallons ? units(tgOver) : sumGallons;
    var mpg = tg > 0 ? units(tm / tg, 2) / 100 : 0; // rounded once to two decimals (TX 56-102 item E)

    twice.forEach(function (k) {
      var at = k.indexOf("@"), info = byCode[slots[k].code], from = k.slice(at + 1);
      var where = at < 0 ? "" : " (" + dateLabel([[from, info.to[from]]]) + ")";
      warnings.push(info.name + where + " is on more than one line, so its miles and gallons are added together. " +
        "The return has one line for each.");
    });
    // Typed figures against typed figures (read at 15 digits, so 0.1 + 0.2 equals a typed 0.3): rounding can't hide a
    // total that really is short, or raise one that isn't.
    if (overrideMiles && tmOver < Number(typedMiles.toPrecision(15))) warnings.push("Your total miles are less than the miles you entered by state.");
    if (overrideGallons && tgOver < Number(typedGallons.toPrecision(15))) warnings.push("Your total gallons are less than the gallons you entered by state.");
    // Also when the MPG rounds to 0.00 (a few miles over a lot of gallons), which would leave every line a credit.
    if (tm > 0 && tg > 0 && (mpg < MPG_LOW || mpg > MPG_HIGH)) warnings.push("That's " + dec2.format(mpg) + " MPG. Most trucks run 5-8. Check your gallons.");

    // Whole taxable gallons (TX 56-102 column K); tax and surcharge round to the cent on each line; the totals add
    // the rounded lines, in whole cents.
    var taxCents = 0, surchargeCents = 0, out = [];
    function sum(keys, field) { return keys.reduce(function (n, k) { return n + (slots[k] ? slots[k][field] : 0); }, 0); }
    codeOrder.forEach(function (code) {
      var info = byCode[code];
      info.lines.forEach(function (line, i) {
        var lm = sum(line.slots, "miles"), lg = sum(line.slots, "gallons");
        var nm = i ? 0 : sum(info.susp, "miles"), ng = i ? 0 : sum(info.susp, "gallons");
        if (!(lm || lg || nm || ng)) return;
        var taxable = mpg > 0 ? units(lm / mpg) : 0;
        var netGallons = taxable - lg;
        var tax = toCents(netGallons * line.diesel);
        var surcharge = toCents(taxable * line.surcharge); // on gallons burned in the state; buying there earns no credit
        taxCents += tax;
        surchargeCents += surcharge;
        out.push({
          key: line.key, code: code, name: info.name, label: line.label, suspended: line.suspended,
          miles: lm, gallons: lg, nontaxableMiles: nm, nontaxableGallons: ng,
          rate: line.diesel, surchargeRate: line.surcharge,
          taxable: taxable, netGallons: netGallons, tax: tax / 100, surcharge: surcharge / 100,
          total: (tax + surcharge) / 100
        });
      });
    });

    return {
      ok: true, errors: errors, warnings: warnings, lines: out,
      totalMiles: tm, totalGallons: tg, fleetMpg: mpg,
      taxTotal: taxCents / 100, surchargeTotal: surchargeCents / 100, netTotal: (taxCents + surchargeCents) / 100,
      jurisdictions: Object.keys(codes).length
    };
  }

  /* The headline for a computeIfta() result: {text, sub, notes, detail}. detail is false while there is nothing
     worth tabling (no input yet, miles without gallons or the reverse, no miles on any state line, or an error).
     rows: the rows computeIfta got, so an error can name its line ("Line 2, Texas: ..."). A row may carry `line`, the
     page line it came from (one page line can be several rows, one for each date range); that is the number named. */
  function summarize(res, rates, rows) {
    var list = Array.isArray(rates) ? rates : rates.rows, byCode = {};
    list.forEach(function (r) { byCode[r.code] = r; });
    function waiting(text) { return { text: text, sub: "", notes: [], detail: false }; }

    if (!res.ok) {
      var order = [], byLine = {};
      res.errors.forEach(function (e) {
        var row = e.row === "totals" ? null : rows[e.row];
        var at = row && row.line !== undefined ? row.line : e.row;
        var key = String(at);
        if (!byLine[key]) {
          var r = byCode[row && row.code];
          byLine[key] = [e.row === "totals" ? "Totals box:" : "Line " + (at + 1) + (r ? ", " + r.name : "") + ":"];
          order.push(key);
        }
        if (byLine[key].indexOf(e.message) < 0) byLine[key].push(e.message); // two date ranges can fail the same way
      });
      var parts = order.slice(0, 3).map(function (k) { return byLine[k].join(" "); });
      if (order.length > 3) parts.push("And " + (order.length - 3) + " more lines to fix.");
      return waiting(parts.join(" "));
    }

    var lines = res.lines; // computeIfta leaves out a line with nothing on it; a non-taxable-only one stays
    if (!res.totalMiles && !res.totalGallons) return waiting("Your numbers show up here as you type.");
    if (!res.totalGallons) return waiting("Add your gallons to see your numbers.");
    if (!res.totalMiles) return waiting("Add your miles to see your numbers.");
    if (!lines.length) return waiting("Add your miles and gallons by state to see your numbers.");
    // A typed total can stand in for missing state miles; then every line would show as credit. Wait instead.
    if (!lines.some(function (l) { return l.miles || l.nontaxableMiles; })) return waiting("Add your miles by state to see your numbers.");

    var n = res.jurisdictions;
    var province = lines.some(function (l) { return byCode[l.code].country === "CA"; });
    var noun = province ? (n === 1 ? "jurisdiction" : "jurisdictions") : (n === 1 ? "state" : "states");
    var where = (n === 1 ? " in 1 " : " across " + n + " ") + noun + ".";
    var text;
    if (res.netTotal >= 0.005) text = "You owe about " + usd(res.netTotal) + where;
    else if (res.netTotal <= -0.005) text = "You have about " + usd(-res.netTotal) + " in credit" + where;
    else text = "You come out about even" + where;

    var surNames = [];
    lines.forEach(function (l) { if (l.surcharge >= 0.005 && surNames.indexOf(l.name) < 0) surNames.push(l.name); });
    var sub = surNames.length ? "That includes " + usd(res.surchargeTotal) + " in " + surNames.join(" and ") +
      " surcharge" + (surNames.length > 1 ? "s" : "") + ", owed on every gallon burned there." : "";
    return { text: text, sub: sub, notes: res.warnings.slice(), detail: true };
  }

  /* What to do with Kit's reply to the form post. Kit's own embed script (ck.5.js) reads the same JSON: status
     "success" is a subscriber, "quarantined" means Kit wants its bot check, anything else carries errors.messages.
     -> {action: "thanks"} | {action: "post"} (plain form post, so Kit runs its own check) | {action: "error", message} */
  function kitResult(httpOk, data) {
    var status = data && data.status;
    if (httpOk && status === "success") return { action: "thanks" };
    if (httpOk && status === "quarantined") return { action: "post" };
    var msgs = data && data.errors && Array.isArray(data.errors.messages) ?
      data.errors.messages.filter(function (m) { return typeof m === "string" && m.trim(); }) : [];
    return { action: "error", message: msgs.length ? msgs.join(" ") : "That didn't go through. Check the address and try again." };
  }

  return { computeIfta: computeIfta, returnLines: returnLines, dateLabel: dateLabel, parseAmount: parseAmount,
    summarize: summarize, kitResult: kitResult, usd: usd, units: units };
});

/* Page wiring for /ifta-calculator. Does nothing under Node or on a page without the calculator. */
(function () {
  "use strict";
  if (typeof document === "undefined") return;
  var form = document.getElementById("ifta-form");
  if (!form) return;

  var STORE = "rigledger-ifta-calc-v2", STORE_V1 = "rigledger-ifta-calc-v1";
  var EXAMPLE = [{ code: "TX", miles: "6000", gallons: "1200" }, { code: "OK", miles: "4000", gallons: "400" }];
  var linesEl = document.getElementById("ifta-lines");
  var totalMilesEl = document.getElementById("ifta-total-miles");
  var totalGallonsEl = document.getElementById("ifta-total-gallons");
  var totalsBox = document.getElementById("ifta-totals");
  var results = document.getElementById("ifta-results");
  var summary = document.getElementById("ifta-summary");
  var live = document.getElementById("ifta-live");
  var rates = null, state = null, liveTimer = null, byCode = {};
  var fromStorage = typeof WeakSet === "function" ? new WeakSet() : { add: function () {}, has: function () { return false; } };

  var usd = RigLedgerIfta.usd, dateLabel = RigLedgerIfta.dateLabel;
  var dec2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  var longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  var dayDate = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

  function gal(x) { return whole.format(x); } // whole gallons, as the return shows them
  function utc(s) { var p = s.split("-"); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2])); }
  function isoDate(s) { return longDate.format(utc(s)); }
  /* A line is what the driver picked: {code, miles, gallons, periods}. `miles` and `gallons` are the plain pair of a
     state with one rate. A state with date ranges has one pair for each, in `periods` ({from-date: {miles, gallons}}),
     and its plain pair stays empty unless an old saved row (from before the split) put figures there. */
  function blankLine() { return { code: "", miles: "", gallons: "", periods: {} }; }
  function froms(code) { var r = byCode[code]; return r && r.periods ? r.periods.map(function (p) { return p.from; }) : []; }
  function taken(l) { return l && (str(l.miles).trim() || str(l.gallons).trim()); }
  /* A line out of storage (or out of the example), with only what is true of the state it names now. A `period` on a
     row is the engine's own shape: it belongs in that range's pair if the state has the range today, and is dropped
     if not (a state with one rate has no ranges; a later quarter's file has different ones), leaving the figures as
     a plain pair. */
  function lineOf(l) {
    var line = { code: str(l && l.code), miles: str(l && l.miles), gallons: str(l && l.gallons), periods: {} }, own = froms(line.code);
    var map = l && l.periods && typeof l.periods === "object" ? l.periods : {};
    own.forEach(function (from) {
      var p = map[from];
      if (p && typeof p === "object") line.periods[from] = { miles: str(p.miles), gallons: str(p.gallons) };
    });
    if (l && own.indexOf(l.period) >= 0 && !line.periods[l.period]) {
      line.periods[l.period] = { miles: line.miles, gallons: line.gallons };
      line.miles = line.gallons = "";
    }
    // Figures typed under a range the file no longer has (a re-export changed the quarter's dates) are never dropped
    // and never priced under a rate they were not typed for: they fall back to the plain pair, where a state that
    // still has ranges shows them with the "Saved before the rate split" note and a Clear.
    Object.keys(map).forEach(function (from) {
      var p = map[from];
      if (own.indexOf(from) < 0 && p && typeof p === "object") {
        line.miles = addAmount(line.miles, str(p.miles));
        line.gallons = addAmount(line.gallons, str(p.gallons));
      }
    });
    return line;
  }
  // Two typed amounts as one (two removed ranges fold into one pair); an amount that isn't a number is kept as typed.
  function addAmount(a, b) {
    if (!b.trim()) return a;
    if (!a.trim()) return b;
    var x = RigLedgerIfta.parseAmount(a), y = RigLedgerIfta.parseAmount(b);
    return x.error || y.error ? a : String(Math.round((x.value + y.value) * 1e6) / 1e6);
  }
  function fresh() { return { lines: [blankLine(), blankLine(), blankLine()], totals: { miles: "", gallons: "" }, totalsOpen: false }; }
  function str(v) { return typeof v === "string" ? v : ""; }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // The v2 state if there is one, else the v1 one read once as it was (no date ranges). Either way what was read is
  // saved straight back as v2; figures under a date range the file no longer has move to the plain pair (see lineOf).
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE));
      if (!s) s = JSON.parse(localStorage.getItem(STORE_V1));
      if (s && Array.isArray(s.lines) && s.lines.length) {
        var loaded = {
          lines: s.lines.map(lineOf),
          totals: { miles: str(s.totals && s.totals.miles), gallons: str(s.totals && s.totals.gallons) },
          totalsOpen: !!s.totalsOpen
        };
        loaded.lines.forEach(function (l) { fromStorage.add(l); });
        state = loaded;
        save();
        return loaded;
      }
    } catch (e) { /* private window or blocked storage: start fresh */ }
    return fresh();
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* still works, just not remembered */ }
  }
  function hasData() {
    return state.lines.some(function (l) {
      return l.code || taken(l) || Object.keys(l.periods).some(function (k) { return taken(l.periods[k]); });
    }) ||
      !!(state.totals.miles.trim() || state.totals.gallons.trim());
  }

  function options(select) {
    select.appendChild(el("option", { value: "" }, "Choose..."));
    [["US", "U.S. states"], ["CA", "Canadian provinces"]].forEach(function (g) {
      var group = el("optgroup", { label: g[1] });
      rates.rows.filter(function (r) { return r.country === g[0]; })
        .sort(function (a, b) { return a.name < b.name ? -1 : 1; })
        .forEach(function (r) { group.appendChild(el("option", { value: r.code }, r.name + " (" + r.code + ")")); });
      select.appendChild(group);
    });
  }

  function periodText(code, from, suspendedNote) {
    var p = byCode[code].periods.filter(function (x) { return x.from === from; })[0];
    // a suspended range's gallons box is headed "Tax-paid gallons bought" at desktop width (the per-box label is
    // clipped there), so the range's own heading, which is visible at every width, says what to type in it
    return dateLabel([[p.from, p.to]]) + (suspendedNote && p.taxable === false ? " (tax suspended: enter all gallons bought)" : "");
  }
  function count(v, unit) {
    var p = RigLedgerIfta.parseAmount(v), n = p.error ? String(v).trim() : whole.format(p.value);
    return n + " " + unit + (n === "1" ? "" : "s");
  }
  // `off`: a tax-suspended range. Its gallons are all the fuel bought there (no tax in the price, so no credit), and
  // they still count toward fleet MPG, so the field must not read "tax-paid".
  function amountField(id, line, field, source, from, off) {
    var label = el("label", { "class": "ifta-field ifta-field-" + field });
    label.appendChild(el("span", { "class": "lbl" }, field === "miles" ? (off ? "Miles (tax suspended)" : "Miles")
      : (off ? "Gallons bought (tax-free)" : "Tax-paid gallons bought")));
    var attrs = { id: id + "-" + field, "data-field": field, "aria-describedby": "ifta-line-" + line + "-err",
      type: "text", inputmode: "decimal", autocomplete: "off" };
    if (from) attrs["data-period"] = from;
    var input = el("input", attrs);
    input.value = source[field];
    label.appendChild(input);
    return label;
  }

  function renderLines(focusIndex) {
    linesEl.textContent = "";
    state.lines.forEach(function (line, i) {
      var n = i + 1, id = "ifta-line-" + n, own = froms(line.code);
      var row = el("div", { "class": "ifta-line" + (own.length ? " ifta-split" : ""), role: "group", "aria-labelledby": id + "-name", "data-index": i });
      row.appendChild(el("span", { "class": "vh", id: id + "-name" }, "Line " + n));
      var code = el("label", { "class": "ifta-field ifta-field-code" });
      code.appendChild(el("span", { "class": "lbl" }, "State or province"));
      var select = el("select", { id: id + "-code", "data-field": "code", "aria-describedby": id + "-err" });
      options(select);
      select.value = line.code;
      code.appendChild(select);
      row.appendChild(code);
      if (own.length) {
        var box = el("div", { "class": "ifta-periods" });
        own.forEach(function (from, k) {
          var pair = el("div", { "class": "ifta-period", role: "group", "aria-labelledby": id + "-p" + k + "-label" });
          pair.appendChild(el("span", { "class": "ifta-period-label", id: id + "-p" + k + "-label" }, periodText(line.code, from, true)));
          var source = line.periods[from] || { miles: "", gallons: "" };
          var off = byCode[line.code].periods[k].taxable === false;
          pair.appendChild(amountField(id + "-p" + k, n, "miles", source, from, off));
          pair.appendChild(amountField(id + "-p" + k, n, "gallons", source, from, off));
          box.appendChild(pair);
        });
        row.appendChild(box);
      } else {
        row.appendChild(amountField(id, n, "miles", line));
        row.appendChild(amountField(id, n, "gallons", line));
      }
      row.appendChild(el("button", { type: "button", "class": "ifta-remove", "data-remove": i, "aria-label": "Remove line " + n }, "Remove"));
      if (own.length && taken(line)) { // figures typed with no date range on a state that has them: shown, never priced
        var note = el("div", { "class": "ifta-stale" });
        var figures = count(line.miles, "mile") + ", " + count(line.gallons, "gallon");
        note.appendChild(el("p", {}, fromStorage.has(line) ? "Saved before the rate split: " + figures + ". Re-enter them by date range."
          : figures + " aren't on a date range. Re-enter them by date range."));
        note.appendChild(el("button", { type: "button", "class": "btn-text", "data-clear-old": i, "aria-label": "Clear the old figures on line " + n }, "Clear"));
        row.appendChild(note);
      }
      row.appendChild(el("p", { "class": "ifta-err", id: id + "-err", hidden: "" }));
      linesEl.appendChild(row);
    });
    if (focusIndex !== undefined) {
      var target = document.getElementById("ifta-line-" + (focusIndex + 1) + "-code");
      (target || document.getElementById("ifta-add")).focus();
    }
  }

  // The engine's rows for the page's lines: each line's plain pair (a blank one for a state with ranges is ignored,
  // a filled one is the "no date range" error) and one row per date range the state has today. `line` is the page
  // line's index, so an error names the line and not the row.
  function engineRows() {
    var rows = [];
    state.lines.forEach(function (l, i) {
      rows.push({ code: l.code, miles: l.miles, gallons: l.gallons, line: i });
      froms(l.code).forEach(function (from) {
        var p = l.periods[from];
        if (p) rows.push({ code: l.code, period: from, miles: p.miles, gallons: p.gallons, line: i });
      });
    });
    return rows;
  }

  function markErrors(errors, rows) {
    Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (n) { n.removeAttribute("aria-invalid"); });
    Array.prototype.forEach.call(form.querySelectorAll(".ifta-err"), function (p) { p.hidden = true; p.textContent = ""; });
    errors.forEach(function (e) {
      var input, msg, text = e.message;
      if (e.row === "totals") {
        input = e.field === "miles" ? totalMilesEl : totalGallonsEl;
        msg = document.getElementById("ifta-totals-err");
        totalsBox.open = true;
      } else {
        var r = rows[e.row], k = r.period ? froms(r.code).indexOf(r.period) : -1, id = "ifta-line-" + (r.line + 1);
        input = document.getElementById(id + (k >= 0 ? "-p" + k : "") + "-" + e.field);
        msg = document.getElementById(id + "-err");
        if (k >= 0) text = periodText(r.code, r.period) + ": " + text;
      }
      if (input) input.setAttribute("aria-invalid", "true");
      if (msg) {
        msg.textContent = (msg.textContent ? msg.textContent + " " : "") + text;
        msg.hidden = false;
      }
    });
  }

  function cell(tag, label, text, cls) {
    var c = el(tag, { role: tag === "th" ? "rowheader" : "cell", "data-label": label }, text);
    if (cls) c.className = cls;
    return c;
  }
  function setText(id, text) { document.getElementById(id).textContent = text; }

  // The visible summary changes as you type; the screen-reader copy waits until typing stops, so it reads once.
  function announce(text) {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () { live.textContent = text; }, 600);
  }

  // The state's name, the line's date range under it, and (on a state's first line) the miles and gallons that weren't
  // taxed because the tax was suspended.
  function stateCell(l) {
    var th = el("th", { role: "rowheader", "data-label": "State" }), box = el("span", { "class": "calc-state" }, l.name);
    if (l.label) box.appendChild(el("span", { "class": "calc-sub" }, l.label));
    var parts = [];
    if (l.nontaxableMiles) parts.push(count(l.nontaxableMiles, "mile"));
    if (l.nontaxableGallons) parts.push(count(l.nontaxableGallons, "gallon"));
    if (parts.length) box.appendChild(el("span", { "class": "calc-sub" }, "Not taxed (suspended " + l.suspended + "): " + parts.join(", ")));
    th.appendChild(box);
    return th;
  }

  function show(res, rows, speak) {
    var detail = document.getElementById("ifta-detail");
    var notes = document.getElementById("ifta-notes");
    var s = RigLedgerIfta.summarize(res, rates, rows);
    summary.textContent = s.text;
    setText("ifta-summary-sub", s.sub);
    notes.textContent = "";
    s.notes.forEach(function (w) { notes.appendChild(el("li", {}, w)); });
    detail.hidden = !s.detail;
    if (speak) announce([s.text, s.sub].concat(s.notes).filter(Boolean).join(" "));
    if (!s.detail) return;
    setText("ifta-mpg", dec2.format(res.fleetMpg));
    setText("ifta-miles", whole.format(res.totalMiles));
    setText("ifta-gallons", whole.format(res.totalGallons));
    setText("ifta-tax", usd(res.taxTotal));
    setText("ifta-sur", usd(res.surchargeTotal));
    setText("ifta-net", usd(res.netTotal) + (res.netTotal <= -0.005 ? " credit" : ""));

    var body = document.getElementById("ifta-rows");
    body.textContent = "";
    res.lines.forEach(function (l) {
      var tr = el("tr", { role: "row" });
      tr.appendChild(stateCell(l));
      tr.appendChild(cell("td", "Taxable gallons", gal(l.taxable)));
      tr.appendChild(cell("td", "Net gallons", gal(l.netGallons)));
      tr.appendChild(cell("td", "Fuel tax", usd(l.tax), l.tax <= -0.005 ? "credit" : ""));
      tr.appendChild(cell("td", "Surcharge", usd(l.surcharge)));
      tr.appendChild(cell("td", "Total", usd(l.total), l.total <= -0.005 ? "credit" : ""));
      body.appendChild(tr);
    });
    setText("ifta-foot-tax", usd(res.taxTotal));
    setText("ifta-foot-sur", usd(res.surchargeTotal));
    setText("ifta-foot-net", usd(res.netTotal));
  }

  function recalc(speak) {
    var rows = engineRows();
    var res = RigLedgerIfta.computeIfta(rates, rows, { miles: state.totals.miles, gallons: state.totals.gallons });
    markErrors(res.errors, rows);
    show(res, rows, speak);
  }
  function changed() { save(); recalc(true); }

  function onEdit(e) {
    var t = e.target, row = t.closest(".ifta-line"), field = t.getAttribute("data-field");
    if (row && field === "code") {
      var i = +row.getAttribute("data-index"), line = state.lines[i];
      if (line.code === t.value) return;
      // Figures belong to the state they were typed for: a pair is never carried to another one (two states can share
      // a date, so a range's figures would land in the wrong box). The first pick keeps what was typed before it.
      state.lines[i] = { code: t.value, miles: line.code ? "" : line.miles, gallons: line.code ? "" : line.gallons, periods: {} };
      renderLines(i); // the boxes depend on the state
    } else if (row && field) {
      var own = state.lines[+row.getAttribute("data-index")], from = t.getAttribute("data-period");
      if (from) (own.periods[from] = own.periods[from] || { miles: "", gallons: "" })[field] = t.value;
      else own[field] = t.value;
    } else if (t === totalMilesEl) state.totals.miles = t.value;
    else if (t === totalGallonsEl) state.totals.gallons = t.value;
    else return;
    changed();
  }
  form.addEventListener("input", onEdit);
  form.addEventListener("change", onEdit);
  form.addEventListener("submit", function (e) { e.preventDefault(); clearTimeout(liveTimer); recalc(false); summary.focus(); });
  form.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.hasAttribute("data-clear-old")) { // only the old plain pair; the state and any ranges typed stay
      var kept = state.lines[+t.getAttribute("data-clear-old")];
      kept.miles = kept.gallons = "";
      renderLines(+t.getAttribute("data-clear-old"));
    } else if (t.hasAttribute("data-remove")) {
      var i = +t.getAttribute("data-remove");
      if (state.lines.length > 1) state.lines.splice(i, 1);
      else state.lines[0] = blankLine();
      renderLines(Math.min(i, state.lines.length - 1));
    } else if (t.id === "ifta-add") {
      state.lines.push(blankLine());
      renderLines(state.lines.length - 1);
    } else if (t.id === "ifta-example") {
      if (hasData() && !window.confirm("Replace your lines with the example?")) return;
      state.lines = EXAMPLE.map(lineOf);
      state.totals = { miles: "", gallons: "" };
      totalMilesEl.value = totalGallonsEl.value = "";
      renderLines(0);
    } else if (t.id === "ifta-clear") {
      if (hasData() && !window.confirm("Clear every line?")) return;
      state = fresh();
      totalMilesEl.value = totalGallonsEl.value = "";
      totalsBox.open = false;
      renderLines(0);
    } else {
      return;
    }
    changed();
  });
  totalsBox.addEventListener("toggle", function () { state.totalsOpen = totalsBox.open; save(); });

  // The page carries the current quarter's dates as text; refresh them from the JSON so a re-export is all the
  // body needs at the quarterly refresh (the <head>, JSON-LD and FAQ still name the quarter: see README).
  function fillRates() {
    var fill = {
      quarter_label: rates.quarter_label,
      period: isoDate(rates.period_start).replace(/, \d{4}$/, "") + " to " + isoDate(rates.period_end),
      return_due: dayDate.format(utc(rates.return_due)),
      retrieved: isoDate(rates.retrieved)
    };
    Array.prototype.forEach.call(document.querySelectorAll("[data-rates]"), function (n) {
      var v = fill[n.getAttribute("data-rates")];
      if (v) n.textContent = v;
    });
  }

  fetch("/ifta-rates.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      rates = data;
      rates.rows.forEach(function (r) { byCode[r.code] = r; });
      state = load();
      fillRates();
      totalMilesEl.value = state.totals.miles;
      totalGallonsEl.value = state.totals.gallons;
      totalsBox.open = state.totalsOpen;
      renderLines();
      recalc(false);
      form.hidden = false;
      results.hidden = false;
      document.getElementById("ifta-loading").hidden = true;
    })
    .catch(function () {
      document.getElementById("ifta-loading").textContent =
        "The rate table didn't load, so the calculator can't run. Check your connection and reload the page.";
    });
})();

/* Reminder sign-up. data-kit-form holds the Kit form's numeric id; until it does, a submit only says the list
   opens soon and nothing is sent anywhere. Only Kit's JSON "success" goes on to /ifta-thanks (kitResult).
   The form ships hidden: without this script it would post to the page itself and get a 405. */
(function () {
  "use strict";
  if (typeof document === "undefined") return;
  var optin = document.getElementById("ifta-optin");
  if (!optin) return;
  document.getElementById("ifta-reminder-form").hidden = false;
  optin.addEventListener("submit", function (e) {
    e.preventDefault();
    var id = optin.getAttribute("data-kit-form"), note = document.getElementById("ifta-optin-note");
    note.hidden = true;
    if (!/^\d+$/.test(id)) {
      note.textContent = "Thanks! The reminder list isn't switched on yet, so nothing was sent and your email wasn't saved. It opens soon.";
      note.hidden = false;
      return;
    }
    var button = optin.querySelector("button"), label = button.textContent;
    optin.action = "https://app.kit.com/forms/" + id + "/subscriptions";
    button.disabled = true;
    button.textContent = "Sending...";
    fetch(optin.action, { method: "POST", body: new FormData(optin), headers: { Accept: "application/json" } })
      .then(function (r) {
        return r.json().catch(function () { return null; })
          .then(function (data) { return RigLedgerIfta.kitResult(r.ok, data); });
      }, function () { return { action: "post" }; }) // network or CORS failure: plain post, Kit shows its own page
      .then(function (out) {
        if (out.action === "thanks") { window.location.href = "/ifta-thanks"; return; }
        if (out.action === "post") { optin.submit(); return; }
        note.textContent = out.message;
        note.hidden = false;
        button.disabled = false;
        button.textContent = label;
      });
  });
})();
