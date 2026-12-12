'use strict';

// People-search sites that publish names, addresses and phone numbers.
//
// For every site we build a link the visitor can open to see their own listing,
// plus the site's opt-out page. For the few sites that answer a plain request,
// we also look up how many records match the name (the `live` function).
// Most sites put a CAPTCHA in front of automated requests; we do not work
// around those, so they stay as manual links.
//
// Link formats other than Spokeo and USPhonebook were written from memory and
// have NOT been verified against the live sites. Check each by hand before
// launch. Also read each site's terms before relying on the live lookups.

const USER_AGENT = 'exposure-scan/0.2';

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
const Slug = (s) => slug(s).split('-').map(cap).join('-');
const toInt = (s) => parseInt(String(s).replace(/,/g, ''), 10);

const PEOPLECONNECT_OPTOUT = 'https://suppression.peopleconnect.us/login';

const BROKERS = [
  {
    name: 'Spokeo',
    search: ({ First, Last, stateName }) =>
      `https://www.spokeo.com/${First}-${Last}${stateName ? '/' + stateName.replace(/ /g, '-') : ''}`,
    optOut: 'https://www.spokeo.com/optout',
    // Page title reads "John Smith, Texas (9,207 matches): ..." or "Results Not Found for ...".
    live: (status, title) => {
      const m = /\(([\d,]+) match(?:es)?\)/i.exec(title);
      if (m) return toInt(m[1]);
      if (status === 404 || /not found/i.test(title)) return 0;
      return null;
    },
  },
  {
    name: 'USPhonebook',
    search: ({ first, last, st }) => `https://www.usphonebook.com/${first}-${last}${st ? '/' + st : ''}`,
    optOut: 'https://www.usphonebook.com/opt-out',
    // Page title reads "249 Public Records Found for John Smith in TX - USPhonebook".
    // The site stops counting at about 250, and answers an unknown name with
    // its generic 404 page, so a 404 tells us nothing.
    cap: 249,
    live: (status, title) => {
      const m = /([\d,]+)\s+Public Records? Found/i.exec(title);
      return m ? toInt(m[1]) : null;
    },
  },
  {
    name: 'Whitepages',
    search: ({ First, Last, ST }) => `https://www.whitepages.com/name/${First}-${Last}${ST ? '/' + ST : ''}`,
    optOut: 'https://www.whitepages.com/suppression-requests',
  },
  {
    name: 'BeenVerified',
    search: ({ first, last }) => `https://www.beenverified.com/people/${first}-${last}/`,
    optOut: 'https://www.beenverified.com/app/optout/search',
  },
  {
    name: 'TruePeopleSearch',
    search: ({ fullName, ST }) =>
      `https://www.truepeoplesearch.com/results?name=${encodeURIComponent(fullName)}${ST ? '&citystatezip=' + ST : ''}`,
    optOut: 'https://www.truepeoplesearch.com/removal',
  },
  {
    name: 'FastPeopleSearch',
    search: ({ first, last, st }) => `https://www.fastpeoplesearch.com/name/${first}-${last}${st ? '_' + st : ''}`,
    optOut: 'https://www.fastpeoplesearch.com/removal',
  },
  {
    name: 'Radaris',
    search: ({ First, Last }) => `https://radaris.com/p/${First}/${Last}/`,
    optOut: 'https://radaris.com/control/privacy',
  },
  {
    name: 'PeopleFinders',
    search: ({ first, last, st }) => `https://www.peoplefinders.com/name/${first}-${last}${st ? '/' + st : ''}`,
    optOut: 'https://www.peoplefinders.com/opt-out',
  },
  {
    name: 'Nuwber',
    search: ({ fullName }) => `https://nuwber.com/search?name=${encodeURIComponent(fullName)}`,
    optOut: 'https://nuwber.com/removal/link',
  },
  {
    name: 'ThatsThem',
    search: ({ First, Last }) => `https://thatsthem.com/name/${First}-${Last}`,
    optOut: 'https://thatsthem.com/optout',
  },
  {
    name: 'ClustrMaps',
    search: ({ First, Last }) => `https://clustrmaps.com/persons/${First}-${Last}`,
    optOut: 'https://clustrmaps.com/bl/opt-out',
  },
  {
    name: 'Intelius',
    search: ({ fullName }) => siteSearch('intelius.com', fullName),
    optOut: PEOPLECONNECT_OPTOUT,
  },
  {
    name: 'TruthFinder',
    search: ({ fullName }) => siteSearch('truthfinder.com', fullName),
    optOut: PEOPLECONNECT_OPTOUT,
  },
  {
    name: 'Instant Checkmate',
    search: ({ fullName }) => siteSearch('instantcheckmate.com', fullName),
    optOut: PEOPLECONNECT_OPTOUT,
  },
];

// Fallback where we don't know a site's own URL pattern: a search-engine query
// limited to that site.
function siteSearch(domain, fullName) {
  return `https://www.google.com/search?q=${encodeURIComponent(`"${fullName}" site:${domain}`)}`;
}

function context({ firstName, lastName, state }) {
  const first = slug(firstName || '');
  const last = slug(lastName || '');
  if (!first || !last) return null;
  const st = /^[A-Za-z]{2}$/.test(state || '') && STATE_NAMES[state.toUpperCase()] ? state.toLowerCase() : '';
  // For sites that take the name as a search query: keep it as typed, minus anything odd.
  const clean = (n) => n.replace(/[^\p{L}\s'-]/gu, '').replace(/\s+/g, ' ').trim();
  return {
    first,
    last,
    First: Slug(firstName),
    Last: Slug(lastName),
    fullName: `${clean(firstName)} ${clean(lastName)}`,
    st,
    ST: st.toUpperCase(),
    stateName: st ? STATE_NAMES[st.toUpperCase()] : '',
  };
}

function buildBrokerLinks(input) {
  const ctx = context(input);
  if (!ctx) return [];
  return BROKERS.map((b) => ({ name: b.name, searchUrl: b.search(ctx), optOutUrl: b.optOut, live: null }));
}

// Stop reading once the title has arrived: it is all we need, and these pages
// can run to several hundred kilobytes.
async function fetchTitle(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
    signal: AbortSignal.timeout(8000),
    redirect: 'follow',
  });
  let html = '';
  if (res.body) {
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      html += decoder.decode(chunk, { stream: true });
      if (/<\/title>/i.test(html) || html.length > 400000) break;
    }
  }
  const m = /<title[^>]*>([^<]*)/i.exec(html);
  return { status: res.status, title: m ? m[1].trim() : '' };
}

const cache = new Map();
const CACHE_MS = 6 * 60 * 60 * 1000;

// Returns the broker links with `live` filled in where a lookup worked:
//   { count: 9207 }  records on that site match the name (atLeast: true when
//                    the site stops counting at that number)
//   { count: 0 }     the site has no listing for the name
//   null             not checked, or the site did not give a clear answer
async function checkListings(input) {
  const links = buildBrokerLinks(input);
  await Promise.all(
    links.map(async (link, i) => {
      const parse = BROKERS[i].live;
      if (!parse) return;
      const hit = cache.get(link.searchUrl);
      if (hit && Date.now() - hit.t < CACHE_MS) {
        link.live = hit.live;
        return;
      }
      try {
        const { status, title } = await fetchTitle(link.searchUrl);
        const count = parse(status, title);
        const cap = BROKERS[i].cap;
        link.live = count == null ? null : { count, atLeast: Boolean(cap && count >= cap) };
      } catch {
        link.live = null;
      }
      if (link.live) {
        if (cache.size > 2000) cache.clear();
        cache.set(link.searchUrl, { t: Date.now(), live: link.live });
      }
    })
  );
  return links;
}

module.exports = { buildBrokerLinks, checkListings, STATE_NAMES };
