# Affiliate launch wizard: plan and phase 1 report

Approved by the owner on 27 December 2026. Stories: AW-01 to AW-19 in `docs/user-stories.md`. Branch: `feature/affiliate-launch-wizard`, from `batch-2`.

## Decisions

| No. | Decision |
| --- | --- |
| D1 | Built in this repository, on top of `batch-2` |
| D2 | One wizard. The engine is in core (`src/core/wizard`); the affiliate module supplies the 12 steps. It covers W-02 to W-04 for affiliate brands. Batch 3 is reduced to the dropshipping steps, the logo (W-01) and optional steps (W-05) |
| D3 | The owner's eight search-traffic weights become a second scoring profile in phase 2. Too little known means no recommendation |
| D4 | Page drafts are ASSISTED: the app prepares the prompt, the owner runs it and pastes the result |
| D6 | Pilot product: InstaDoodle, if its seller's terms permit review sites |
| D7 | Hosting: trial on Hostinger in phase 3 before paying for Vercel Pro |

## Phases

| Phase | Steps | Stories | Migrations |
| --- | --- | --- | --- |
| 1 | Engine, saved state, platforms, 1 to 3 | AW-01 to AW-07 | 0013, 0014 |
| 2 | 4 to 6 | AW-08 to AW-10 | 0015 |
| 3 | 7 to 10 | AW-11 to AW-15 | 0016, 0017 |
| 4 | 11 and 12 | AW-16 to AW-19 | 0018 |

## Phase 1: differences from the plan

- One table, `wizard_steps`, instead of `wizard_runs` and `wizard_steps`: a brand has one wizard, so a second table held nothing.
- `aff_platform_facts` and `aff_platform_guide` were added, so that figures and guides are data the owner can edit, each with its source.
- The wizard tab shows for affiliate brands only until the dropshipping steps exist.
- A brand cannot set up a site or create legal pages without a domain, because the legal text names it.

## Phase 1: protections proved to fail when removed

Run on 27 and 28 December 2026 on scratch databases. Each change was made to a copy; the named suites then failed for that reason.

| # | Protection removed | Caught |
| --- | --- | --- |
| S1 | A viewer or client admin may write the wizard | Yes |
| S2 | Any signed-in person reads every wizard | Yes |
| S3 | A saved step may name another client | Yes |
| S4 | The request may say who saved a step | Yes |
| S5 | A brand's domain may be cleared | Yes |
| S6 | A site may be set up without a domain | Yes |
| S7 | A legal page may be made without a domain | Yes |
| S8 | A figure without a source is accepted | Yes |
| S9 | A rule without a source is accepted | Yes |
| S10 | AUTO is accepted for a platform with no code behind it | Yes |
| S11 | A long private-looking number is accepted as an account name | Yes |
| S12 | An Indian PAN is accepted as an account name | Yes |
| S13 | Anyone may change the rule pack | Yes |
| S14 | save_platform does not check for the owner | Yes |
| S15 | A password-only session reads platforms | Yes |
| S16 | A viewer may change an account's status | Yes |
| S17 | Another client reads an account's status | Yes |
| S18 | A dropshipping brand may hold an affiliate account | Yes |
| S19 | Account changes are not audited | Yes |

## Phase 2: differences from the plan

- Step 5 runs as ASSISTED, not AUTO: no official source supplies all the figures, so a person enters the missing ones.
- The minimum score for a recommendation is 40 out of 100 and the scales behind each figure are starting values; both live in `scoring_configs`.
- Fixed from phase 1: a step's first save now starts in its highest mode instead of GUIDED.

## Phase 2: protections proved to fail when removed

Run on 28 December 2026.

| # | Protection removed | Caught |
| --- | --- | --- |
| S20 | Incomplete search weights are accepted | Yes |
| S21 | A figure without a source is accepted | Yes |
| S22 | Impossible figures are accepted | Yes |
| S23 | A check may be answered without a source | Yes |
| S24 | A found reason does not stop approval | Yes |
| S25 | Unanswered checks do not stop approval | Yes |
| S26 | A product may be created already approved | Yes |
| S27 | A reason found later leaves the approval | Yes |
| S28 | Rejection checks can be deleted | Yes |
| S29 | Another client reads the research | Yes |
| S30 | A viewer may change the research | Yes |
| S31 | Approval without the seller's terms | Yes |
| S32 | A comparison without an approved product | Yes |
| S33 | A comparison fact without a source | Yes |
| S34 | An Unknown fact may be confirmed | Yes |
| S35 | A changed fact stays confirmed | Yes |
| S36 | Checks are not audited | Yes |

## Phase 3: differences from the plan

- `aff_original_notes` replaces the planned `aff_test_records`: a dated observation counts as original too, and only a test needs evidence. `aff_images` was added; pictures are shrunk in the browser (which also drops their location data) and kept in the database, so no storage service is needed.
- The About page is an ordinary page with a prepared draft. No legal template was changed.
- Step 10 runs as ASSISTED: the DNS records and Google Search Console are the owner's to do.
- The gate applies to sites with wizard pages only. A site made by hand on the Site and links tab keeps its earlier rules.
- The disclosure on articles moved from the bottom of the page to the top, for every site (C10).
- The Hostinger trial (D7) is the owner's to run: `docs/hosting-trial.md`.

## Phase 3: protections proved to fail when removed

Run on 28 December 2026.

| # | Protection removed | Caught |
| --- | --- | --- |
| S37 | A name is called free without a source | Yes |
| S38 | The domain may use a seller's or rival's name | Yes |
| S39 | A live site's domain may be changed | Yes |
| S40 | A page may be created already published | Yes |
| S41 | An SVG, which can carry scripts, is accepted as a picture | Yes |
| S42 | A licensed picture needs no licence | Yes |
| S43 | A test needs no evidence | Yes |
| S44 | A note may be dated in the future | Yes |
| S45 | A note or picture on a published page may be removed | Yes |
| S46 | Another client reads names, notes and pictures | Yes |
| S47 | A viewer may add names | Yes |
| S48 | Visitors can fetch a picture no page shows | Yes |
| S49 | A viewer may change the look | Yes |
| S50 | A page is published without a current pass | Yes |
| S51 | Text that was not checked is published | Yes |
| S52 | A run with findings counts as a pass | Yes |
| S53 | A pass survives a change to the site | Yes |
| S54 | The result of an old snapshot is recorded | Yes |
| S55 | Signed-in people record their own result | Yes |
| S56 | Pages are published unread | Yes |
| S57 | A viewer may publish | Yes |
| S58 | A viewer reads the full snapshot | Yes |
| S59 | A site goes live without the check | Yes |
| S60 | Another client reads the results | Yes |
| S61 | Hand-made sites are caught by the gate | Yes |

## Known limits

- The registry is asked about .com and .net names only; others show Unknown. The real registry has not been called from the application, only read by hand; the tests use prepared answers.
- The name check knows the product, its rivals, the platforms and about 55 famous brands. It is not a trademark search; the owner does that and ticks a box.
- The compliance check reads wording and structure. It cannot judge truth, and it is not legal advice.
- The boxes "I own this domain", "I submitted it" and "This really happened" rest on the owner's word.
- Each approved product has its own review, comparison and guide; the wizard builds a site around one product at a time.
- No site has been published from the hosted project. The first real publication needs the application deployed (`docs/hosting-trial.md`).
- The database enforces the four rejection checks. The 60% information limit and the minimum score are enforced by the wizard only: an owner or operator can still approve a checked product with a low score on the Offers tab.
- The app cannot tell whether a source really says what was entered. It records the page, so a person can check.
- Steps 4 to 6 were tested with invented products, not with a real marketplace paste.
- The niche warnings look for common risky words and can miss others.
- The account name check catches emails, long numbers, PAN-shaped values and common key prefixes. It cannot recognise every private value.
- Platform figures are as published on 27 December 2026. The ratings (good, fair, hard) are our own reading.
- The ClickBank connection check has been tested only for its failure path. The success path needs a real key.
- The wizard's own saves are not in the audit log; each step keeps who last saved it and when.
