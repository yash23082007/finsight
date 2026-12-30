# FinSight improvement plan and audit

Audit of the local main branch against the December 30 blueprint. The live report describes an older UI in several places. Verify the built app before rollout.

## 1. Launch blockers

- FS-01 through FS-04. The panel background shorthand wins over the gradient. Animated ancestors also create containing blocks around fixed dialogs. Give the score its own background, move dialogs to the document with native focus management, raise the toolbar and close transient UI on navigation. Center authentication actions.
- FS-05 and FS-06. The existing sample generator can hang when there are too few days. Bound it, put four months of fictional data in an isolated workspace, and allow public access even when the API is offline. Provide recovery guidance because there is no mail delivery service.

## 2. Ledger and account quality

- FS-07 through FS-10. The two forms are on separate routes in this checkout. Share one labeled form. Use Markdown for replies, keep evidence collapsed, improve password controls, separate login and signup validation and give both stable routes.
- FS-11 through FS-13. The score components are normalized percentages. Expose raw ratios and points. Require adjacent months for comparisons. Keep the shell mounted during refresh, distinguish empty states and sort across the whole filtered ledger before cursor pagination on both databases.

## 3. Navigation and growth features

- Finish chart, sidebar, legal, checklist, settings and import polish. Reuse the existing goal update API. Add a live scenario comparison with milestones.
- Add local CSV and text PDF processing, password entry, reconciliation and download. Keep the existing server import explicit and separate. Store opt-in rules per account or browser workspace. Test with synthetic Indian bank and card layouts.
- Derive recurring bills, frequent UPI payments and monthly sharing cards from the ledger. Default sharing to percentages and exclude identifiers.
- Verify using isolated API tests, frontend unit tests, a production build and browser flows. Stage external launch material separately. Hosting migrations, live monitoring accounts, production changes and public posts require operator action.
