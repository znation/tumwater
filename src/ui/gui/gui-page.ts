/** The dashboard page shell served at `/` by `tumwater gui`: the markup of the zero-dependency
 * single-file app, with its stylesheet (gui-styles.ts) and browser logic (gui-client.ts)
 * inlined. The shell is a sidebar beside a main column. The sidebar is the team's frame on
 * every view: which project this is and whether its team is up (build, main check), the
 * views — Team's carrying a badge while something needs a human — and the team-wide
 * controls: today's spend against the cap, and pause. The main column shows one view at a
 * time: Team (alerts for whatever needs a human, the composer that steers the director or
 * one role, today's progress, every role grouped by what it is doing, the backlog, and the
 * notable activity), History, Usage, Failures, Pending, or Settings. A drawer opens any
 * role's detail and live transcript, or any backlog entry in full. Kept apart from
 * the route table (gui/gui-routes.ts), which stays about serving. */
import { GUI_CLIENT_JS } from "./gui-client.js";
import { GUI_STYLES } from "./gui-styles.js";
import { iconSvg, LOGO_SVG } from "./gui-icons.js";

const FAVICON = `data:image/svg+xml,${encodeURIComponent(LOGO_SVG.replace(' class="logo"', ""))}`;

/** The dashboard's HTML page, served by the route table (gui/gui-routes.ts): one
 * template literal with the styles, the client JS and the FAVICON inlined. */
export const GUI_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>tumwater</title>
<link rel="icon" href="${FAVICON}">
<script>try{var t=localStorage.getItem("tumwater-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch{}</script>
<style>${GUI_STYLES}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="shell">
<aside class="sidebar" aria-label="Team">
  <div class="side-top">
    <a class="brand" href="#team" aria-label="tumwater team">${LOGO_SVG}<span>tumwater</span></a>
    <div class="side-top-actions">
      <button type="button" class="icon-btn" id="themetoggle" title="Switch between light and dark" aria-label="Switch between light and dark">${iconSvg("sun", "theme-sun")}${iconSvg("moon", "theme-moon")}</button>
    </div>
  </div>
  <div class="side-project">
    <div class="side-label">Project</div>
    <div class="project" id="project" title="Project directory">&nbsp;</div>
    <div class="side-status" id="statuschips" aria-live="polite"></div>
  </div>
  <nav class="side-nav" id="viewnav" aria-label="Views">
    <a href="#team" id="tab-team" class="tab active" aria-current="page">${iconSvg("grid")}<span>Team</span><span class="badge t-red" id="navbadge" hidden></span></a>
    <a href="#history" id="tab-history" class="tab">${iconSvg("list")}<span>History</span></a>
    <a href="#usage" id="tab-usage" class="tab">${iconSvg("bars")}<span>Usage</span></a>
    <a href="#failures" id="tab-failures" class="tab">${iconSvg("alert")}<span>Failures</span></a>
    <a href="#pending" id="tab-pending" class="tab">${iconSvg("merge")}<span>Pending</span></a>
    <a href="#settings" id="tab-settings" class="tab">${iconSvg("settings")}<span>Settings</span></a>
  </nav>
  <div class="side-controls">
    <div class="menu-anchor up" id="budgetwrap"></div>
    <div class="menu-anchor up" id="pausewrap"></div>
    <div class="menu-anchor up" id="stopwrap"></div>
  </div>
</aside>
<main id="main" class="main">
  <section id="team-view" class="view" aria-labelledby="team-title">
    <div class="view-head">
      <div><h1 id="team-title">Team</h1><p id="teamsub">&nbsp;</p></div>
    </div>
    <div id="alerts" class="alerts" aria-live="polite"></div>
    <form id="promptform" class="composer" autocomplete="off">
      <div class="composer-row">
        <label class="composer-target"><span class="sr-only">Send to</span><select id="prompttarget" class="field"><option value="director">Director</option></select></label>
        <textarea id="prompt" rows="1" placeholder="Tell the team what to do next…" aria-label="Prompt"></textarea>
        <button type="submit" class="btn btn-primary" id="promptsend" title="Send (Enter)">${iconSvg("send")}<span>Send</span></button>
      </div>
      <div id="promptimages" class="chips" hidden></div>
      <div id="promptimagenote" class="composer-note" hidden></div>
      <div class="composer-foot">
        <span id="prompthint"></span>
        <span class="composer-meta"><span id="promptcount"></span><a href="#" id="queuelink" hidden></a></span>
      </div>
    </form>
    <div id="stats" class="stats five"></div>
    <section class="card" aria-labelledby="roles-title">
      <header class="card-head">
        <h2 id="roles-title">Roles</h2>
        <label class="roles-grep"><span class="sr-only">Search roles</span><input class="field" id="rolesgrep" type="search" placeholder="Search roles…" autocomplete="off"></label>
        <div class="spacer"></div>
        <button type="button" class="btn btn-sm" id="resetall" title="Zero every role's runs, commits, tokens, and cost — scheduling is untouched">${iconSvg("refresh")}<span>Reset counters</span></button>
        <div class="menu-anchor" id="wakelaterwrap"><button type="button" class="btn btn-sm" id="wakelater" aria-haspopup="menu" title="Wake every role later">${iconSvg("clock")}<span>Wake later</span></button></div>
        <button type="button" class="btn btn-sm" id="wakeall" title="Wake every role now, skipping any sleep">${iconSvg("bolt")}<span>Wake all</span></button>
      </header>
      <div class="table-wrap">
        <table class="table roles" id="rolestable">
          <thead><tr><th class="c-role">Role</th><th class="c-status">Status</th><th class="c-activity">Now, or the last result</th><th class="c-today num">Spent today</th><th class="c-actions"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody id="rolerows"></tbody>
        </table>
      </div>
    </section>
    <div class="grid-2">
      <section class="card" id="backlogcard" aria-labelledby="backlog-title">
        <header class="card-head">
          <h2 id="backlog-title">Backlog</h2>
          <div class="spacer"></div>
          <div class="seg" id="backlogtabs" role="tablist" aria-label="Backlog sections"></div>
          <label id="backlogreadywrap"><input class="field" id="backlogready" type="checkbox"><span>Ready only</span></label>
          <label id="backlogheldwrap"><input class="field" id="backlogheld" type="checkbox"><span>Held only</span></label>
          <label id="backlogrolewrap" hidden><span class="sr-only">Role</span><select class="field" id="backlogrole"><option value="">All roles</option></select></label>
          <label><span class="sr-only">Search</span><input class="field" id="backloggrep" type="search" placeholder="Search backlog…" autocomplete="off"></label>
        </header>
        <div id="backlog" class="list"></div>
      </section>
      <section class="card" aria-labelledby="activity-title">
        <header class="card-head">
          <h2 id="activity-title">Activity</h2>
          <div class="spacer"></div>
          <div class="seg" id="feedfilter" role="tablist" aria-label="Activity filter">
            <button type="button" data-filter="notable" class="active">Notable</button><button type="button" data-filter="all">All events</button>
          </div>
          <label><span class="sr-only">Role</span><select class="field" id="feedrole"><option value="">All roles</option></select></label>
          <label><span class="sr-only">Outcome</span><select class="field" id="feedoutcome"></select></label>
          <label><span class="sr-only">Window</span><select class="field" id="feedwindow"></select></label>
          <span id="feedstep" style="display:none"><button type="button" class="btn btn-sm" id="feedearlier">◀ Earlier</button><button type="button" class="btn btn-sm" id="feedlater">Later ▶</button></span>
          <label><span class="sr-only">Search</span><input class="field" id="feedgrep" type="search" placeholder="Search activity…" autocomplete="off"></label>
        </header>
        <ol id="feed" class="feed"></ol>
      </section>
    </div>
  </section>
  <section id="history" class="view" aria-label="History" hidden></section>
  <section id="report" class="view" aria-label="Usage" hidden></section>
  <section id="failures" class="view" aria-label="Failures" hidden></section>
  <section id="pending" class="view" aria-label="Pending" hidden></section>
  <section id="settings-view" class="view" aria-label="Settings" hidden></section>
</main>
</div>
<aside id="drawer" class="drawer" role="dialog" aria-labelledby="drawertitle" hidden>
  <div class="drawer-head"><div id="drawerhead" class="drawer-title"></div><button type="button" class="icon-btn" data-act="close" title="Close (Esc)" aria-label="Close">${iconSvg("x")}</button></div>
  <div id="drawerbody" class="drawer-body"></div>
</aside>
<div id="scrim" class="scrim" hidden></div>
<div id="flash" class="toast" role="status" aria-live="polite"></div>
<script>
${GUI_CLIENT_JS}
</script>
</body>
</html>
`;
