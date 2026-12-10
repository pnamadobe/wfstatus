# AEM Assets View – Workfront Approval Status Side Panel (PLAN)

Status: **planning only, no code yet.** Last updated Dec 10 2026.

## 1. Goal

An App Builder UI extension for **AEM Assets View → asset Details view** that adds a side-rail panel showing, for the open asset:

- Workfront **approval status** (overall + per stage / participant)
- Approval **history** (decisions, who/when, earlier versions)
- Other relevant Workfront context (project, task/issue, owner, program/portfolio, deadlines, deep links)

Read-only for v1. Workfront and AEM are in the same IMS Org.

## 2. Environment facts (verified via your MCPs)

| Item | Value |
| --- | --- |
| IMS Org | `4A603BC061E191130A495FEF@AdobeOrg` = Dev Console org **"Adobe Internal Peter Nam" (767251)**. Same org as `aembulkmeta` / `appbuilder-tester`. **Not** org 393012 (aemfacerec / aemcontactsheets). |
| Workfront | `peternam-06022501.testdrive.workfront.com` (user: Peter Nam) |
| AEM author (WF-linked) | `author-p59602-e520244.adobeaemcloud.com` (PROD). WF's AEM provider config `doccfg 680aba03000621c204a62b5f4a9339ef` points at this host. DEV `e475952`, STAGE `e520280` also exist. |
| Extension point | `aem/assets/assetsview/1` → `detailSidePanel.getPanels()` (needs Assets Ultimate; your other extensions already run here) |
| Test asset | `man-with-thermostat.jpg` (ACTIVE), `/content/dam/workfront/Global Marketing/Seasonal/2025/Peter's test project 042402/Final/Web/`, id `urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075`, linked to **2** WF documents in one project (status Planning) |

## 3. Key findings that shape the design

### 3.1 How an AEM asset maps to Workfront
- WF stores the AEM link on **DocumentVersion**: `externalStorageID = urn:workfront:documents:aem:<authorHost>:<url-encoded asset id>`, e.g. `...:author-p59602-e520244.adobeaemcloud.com:urn%3Aaaid%3Aaem%3A<uuid>`, plus `documentProviderID` (`680ac354…` here).
- Assets View hands the extension the asset `id` (`urn:aaid:aem:<uuid>`) and `path` via `host.details.getCurrentResourceInfo()` → we can compute the key directly.
- **Mapping is 1 → N.** One AEM asset can be linked from several WF documents / projects (confirmed: `2bb4fb1c…`, `d81413a8…`). UI must list all links, not assume one.
- AEM-side hint: assets sent from WF carry `workfront:projectId / projectName / programName / portfolioName / projectStart / documentDescription` metadata. Useful as a fast, secondary signal; not authoritative (can be stale or missing for assets linked from AEM).
- WF → AEM direction only: AEM metadata does not flow back into WF.

### 3.2 Four different "approval" models exist in Workfront
| Model | Where | Notes |
| --- | --- | --- |
| **Unified approvals** (Frame.io viewer, Adobe cloud storage) | `GET https://workfront.adobe.io/unified-approvals/public/api/v1/approvals/DOCV/{docvId}` | Richest data: overall status, stages, participants, per-participant `activities` (notifiedAt/openedAt/decision/decisionDate), deadlines, locks, parallel `paths`. Statuses: not started, notified, pending review, in review, needs work, reviewed, approved, approved with changes, withdrawn. |
| **Workfront Proof** (ProofHQ, legacy storage) | `documentVersion` proof fields | Docs say you can proof a *linked* AEM asset (enhanced connector). |
| **Legacy document approvals** | `documentApproval` | Simple approver + date. |
| **Work-item approvals** | Approval process on the task / issue / project the doc hangs off (`awaitingApproval`, approver statuses) | Gives context even when the doc itself has no approval. |

Design consequence: a **provider abstraction** in the backend that normalizes all models into one display model.

### 3.3 Reality check on your data (today)
- Unified approvals: **0** in the instance. Proofs: **0**. Legacy doc approvals: **1** (not on an AEM-linked doc). Work-item awaiting approvals: **7**.
- AEM-linked document versions: **154**, none has an approval.
- `approvals_get_approval_info` on two AEM-linked versions → "No approval workflow found".
- Workfront docs state *"Review and approval workflows are not supported for linked AEM assets"* (unified-approvals era). So there may be **no way today to have a unified approval on an AEM-linked doc**. This must be resolved in Phase 0 before UI work (see §7 Q1).

### 3.4 Auth & network (biggest technical risk)
- Workfront APIs are **not browser-callable (CORS)** → all WF calls go through an **App Builder runtime action** (same pattern as aemfacerec / aembulkmeta).
- The host gives the panel the signed-in user's IMS token + org via `host.auth.getIMSInfo()` and an API key via `getApiKey()`. Those belong to the **Assets View client**, not ours; the WF gateway may reject them (client/scope mismatch). Unknown until tested.
- Unified Approvals needs headers: `Authorization: Bearer`, `x-api-key`, `x-gw-subdomain` (WF subdomain), `x-request-id` (uuid). Core WF `/attask/api` has no clearly documented IMS-bearer header (legacy OAuth used `sessionID`).
- **Legacy WF OAuth2 / API keys must not be used**: new apps already blocked (Nov 1 2026), existing ones stop **Feb 1 2027**. Use Adobe Developer Console credentials.

| Option | How | Pros | Cons |
| --- | --- | --- | --- |
| **A. Token passthrough** | Action forwards the Assets View user token (+ its api key) to WF | Runs as the user, zero setup, WF permissions enforced | May simply be rejected; cheap to test (Spike S1) |
| **B. OAuth Server-to-Server** | Dev Console project (org 767251) + "Adobe Workfront" API; action fetches tokens as technical account `techacct` | Reliable, simple, matches `AEM_SC_JSON` pattern in aemfacerec | Runs as a service identity → must gate who sees what (visibility policy, §6) |
| **C. User OAuth (SPA/PKCE or Web App)** | Panel signs the user in against our own client | Per-user WF permissions, best security | Sign-in UX in an iframe, more moving parts |

Recommendation: **spike A, build MVP on B behind an `AuthProvider` interface**, upgrade to A or C if validated.

## 4. Architecture

```
Assets View (host)
  └─ extension iframe (ExtensionRegistration)  → register(): detailSidePanel.getPanels()
  └─ panel iframe  /#wf-status                 → attach(): getCurrentResourceInfo(), getIMSInfo(), getAemHost(), theme, locale
        └─ POST runtime action  wf-status  (web:yes, require-adobe-auth:true)
              1. validate caller (IMS token, org must equal configured org, AEM host allowlist)
              2. linkage:  assetId → WF documents/versions   (externalStorageID lookup; fallback AEM metadata)
              3. in parallel: approval providers + work-item/project context + version list
              4. resolve participant IDs → names (cached)
              5. normalize → { links[], approvals[], history[], warnings[] }   (short TTL cache in aio-lib-state)
```

Proposed layout (follows aemfacerec conventions: React 16 + Spectrum, `@adobe/uix-guest ^0.10.5`, Node ≥ 20, `node --test`):

```
aemassets-wfstatus/
├─ app.config.yaml                          # extensions: aem/assets/assetsview/1 ; configSchema (WF subdomain, AEM host, S2S creds secret)
├─ hooks/post-deploy.js                     # prints Extension Manager preview URL (copy from siblings)
└─ src/aem-assets-assetsview-1/
   ├─ ext.config.yaml
   ├─ actions/wf-status/index.js
   ├─ actions/lib/{auth,workfront-client,linkage,users,cache,normalize,security}.js
   ├─ actions/lib/providers/{unified,proof,docApproval,workItem}.js
   ├─ web-src/src/components/{App,ExtensionRegistration,WfStatusPanel,ApprovalStages,HistoryTimeline,ContextCard,EmptyStates}.js
   └─ test/                                 # fixtures + contract tests + jsdom UI tests
```

### Normalized model (what the UI consumes)
```
links[]:     { documentId, versionId, name, version, isCurrent, project{…,url}, parent{type,name,status,assignee,due,url} }
approvals[]: { model, links→version, status, decisionDate, deadline, stages[{name,status,isActive,deadline,participants[{name,role,status,decision,decisionDate,notifiedAt,openedAt}]}], paths[], url }
history[]:   { ts, actor, event, stage, version }   // derived timeline, newest first
warnings[]:  e.g. "linked to 2 documents", "approval API unavailable", "partial data"
```

## 5. UI plan (React Spectrum, light/dark via `theme.getThemeInfo()`)

1. **Summary header**: status badge (Approved / In review / Needs work / Pending / No approval / Not linked in Workfront), deadline, "Open in Workfront" deep link.
2. **Stages**: stepper with participants, role (approver/reviewer), status, decision + timestamp, locked/active markers; parallel paths grouped.
3. **History**: timeline of notify / open / decide events; version switcher for earlier document versions.
4. **Context card**: project (status, owner, program/portfolio), task or issue (status, assignee, due), document description.
5. **Multiple links**: if the asset maps to several WF documents, a compact selector with the most recently active selected.
6. States: loading skeleton, not-linked, no approval, no access, WF unreachable, partial data; Refresh button + refresh on focus.
7. `getPanels()` always returns the panel for v1 (simple); later optionally hide it for unlinked assets after a cheap linkage check.

## 6. Security & robustness
- Never log tokens; minimize response fields; validate AEM host against allowlist (pattern from aemfacerec `security.js`).
- Org check: caller's IMS org must equal configured org.
- **Visibility policy** (needed with option B): v1 = anyone who can open the asset in AEM may see its WF approval summary, with names but no email/PII. Stricter mode later via A/C.
- Retries with backoff + bounded concurrency; per-call timeouts; cache with short TTL; graceful partial results.
- Unified Approvals spec has a "deprecated" and a current variant → keep parsing tolerant and isolated in the provider.

## 7. Decisions (confirmed Dec 10 2026)
1. **Approval models: all four** (unified, Proof, legacy document approval, work-item approvals) are in v1 scope, behind the provider abstraction. Because AEM-linked docs have none of these today, Phase 0 must establish what Workfront actually allows on them.
2. **Auth: spike token passthrough (S1), fall back to a Dev Console OAuth Server-to-Server technical account** in org 767251, behind an `AuthProvider` interface.
3. **Scope: read-only v1.** No approve / remind / start-approval actions.
4. **Environment: PROD author `author-p59602-e520244` only.** Keep the AEM host and Workfront subdomain in config (not hard-coded) so STAGE / DEV can be added later.
5. **Test data: allowed, with explicit confirmation before every write** via the Workfront MCP. Nothing has been written so far.

### Still open
- How do assets get approved in your real flow today (e.g. WF-native doc approved, then "Send to AEM")? Phase 0 / S5 will answer part of this empirically.
- Visibility policy under S2S: who may see Workfront data for an asset (default proposed: anyone who can open the asset in AEM, names only, no emails).

## 8. Phases

**Phase 0 – Spikes & test data (go / no-go)**
- S1 Assets View token + `getApiKey()` against `workfront.adobe.io/unified-approvals` and `/attask/api`.
- S2 Resolve `externalStorageID` → docs/versions via WF REST (confirm endpoint + filter; `x-gw-subdomain` value for the `testdrive` lane).
- S3 `GET …/approvals/DOCV/{id}` on a real approval; capture fixtures.
- S4 Participant ID (`…@…e`) → name/email resolution.
- S5 Create approval(s) on AEM-linked docs vs on WF-native docs "sent to AEM"; learn what Workfront permits.
- S6 Log exact `getCurrentResourceInfo()` / `getIMSInfo()` shapes in the panel.

**Phase 1 – Scaffold**: new Dev Console project `aemassets-wfstatus` (org 767251, Stage + Production), `aio app init` with `@adobe/aem-assets-assetsview-ext-tpl`, add "Adobe Workfront" API, config schema, local run via `ext.aem%2fassets%2fassetsview%2f1=https://localhost:9080&devMode=true`.

**Phase 2 – Backend MVP**: `AuthProvider` (passthrough or S2S per S1), linkage, unified provider, work-item/project context, normalization, tests on recorded fixtures.

**Phase 3 – UI MVP**: panel, states, version/link selection, theming (works with unified + context first).

**Phase 4 – Remaining providers (in v1 scope)**: Proof, legacy document approval, work-item approvals in the common model; history across versions; caching; resilience.

**Phase 5 – Hardening & release**: security pass, a11y, perf budget, Stage → Production deploy, Extension Manager enablement, README.

**Later / out of scope for v1**: approval actions, folder-level or Browse-view badges, Workfront Planning record info, I/O Events–driven live refresh, Frame.io comments (not exposed through WF API).

## 9. Testing
- `node --test` contract tests against fixtures from S3 (all statuses, parallel paths, multi-link, empty).
- jsdom UI tests (pattern from aemfacerec `ui-*.test.js`).
- Manual E2E on PROD author with `man-with-thermostat.jpg` (2 links) + a test approval.
