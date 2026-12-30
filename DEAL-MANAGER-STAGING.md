# Deal Manager — development staging (not deployed)
December 30, 2026. This branch contains the tested calculation and official Oregon DMV 735-226 fill helpers. It does NOT change the live portal/database. Do not use these for final contracts until integrated and verified.

## Integration
- Existing manager-only intake: staff/inventory.js, public.dales_deal_intake. Add a separate manager-only RLS table for deal details; no anonymous policies, no customer data in published inventory or in GitHub.
- Draft inputs: primary/joint owner legal names, ID, birth date, addresses, county, phone, email; vehicle VIN, body style, title/plate, fuel, confirmed manufacturer combined MPG, prior state/brand; sale price, trade and payoff, down payment, APR, number and cadence of payments, insurance, lienholder. Default document fee $50, reducible/waivable. Keep customer data off local storage; use browser-local PDF fill.
- Purchase order: modern branded layout based on paper sample awaiting upload. Do not invent or replace contract language. Payment worksheet is an estimate, not a compliant retail installment contract; existing CarPay workflow remains in use until a separate approved contract/account implementation.
- Confirm signed paperwork, VIN inspection and secure odometer disclosure manually. No pre-certification. Form 226 line 4 is special unavailable-seller-disclosure certification, not routine mileage.
- Verify title/registration fee schedule at transaction date: https://www.oregon.gov/odot/dmv/pages/fees/vehicle.aspx and https://www.oregon.gov/odot/DMV/docs/Chapter_M.pdf . Current model covers ordinary used passenger vehicles only. Manual review for special plate, tax/late fees, title exception, road usage charge changes. County is where vehicle resides.
- Lienholder for in-house financing: Dales Auto Sales LLC, 3872 Old Hwy 99 South, Roseburg OR 97471; dealer DA7974. Outside finance uses the actual lender, cash has no lienholder.

## Test assets
Before UI integration, vendor the blank official form and pinned MIT-licensed pdf-lib (include license).
- `https://www.oregon.gov/odot/forms/dmv/226fill.pdf` revision 4-26, SHA256 209fe8b945677685c222eab27f0942115e3c6bb116b8db155cae4b74d98ff394
- `https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js` SHA256 0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f
- license: https://unpkg.com/pdf-lib@1.17.1/LICENSE.md
Use local files (not runtime third-party CDN). If the DMV revises its form, inspect and verify the new field mapping before use.
Run `node --test tests/deal-calculations.test.cjs`.
Run `DALES_PDF_LIB=/absolute/path/pdf-lib.min.js DALES_FORM_226=/absolute/path/226fill.pdf node --test tests/deal-form226.test.cjs`.
Both suites passed locally (7 tests); a fictional populated DMV PDF was rendered and visually checked. pdf-lib reports large integer warnings while loading the state PDF; the saved form remains editable and renders. Validate with the dealership's PDF viewer/printer before going live.
