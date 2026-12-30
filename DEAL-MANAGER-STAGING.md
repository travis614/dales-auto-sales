# Deal Manager paperwork pilot

Manager-only deal editor uses sold vehicle intake. Deploy database/deal_details.sql first, then deploy app. No public inventory integration contains deal records. The browser locally fills Oregon 226 (revision 4-26), and creates a customer purchase order using the dealership's supplied paper example and transparent logo. No signatures or official odometer/VIN certifications are automated. The purchase order does not copy the old form's arbitration or attorney fee boilerplate; have management review terms and matching Buyers Guide before use. The payment schedule is only a proposed estimate; retain approved retail installment contracts and CarPay for account servicing. Verify fees, MPG, title and registration documents and printed copies before signing.

Run `node --test tests/deal-*.test.cjs`. Nine local tests passed, including a mocked manager private save/reopen, fee/payment tests and PDF generation with fictional data. Real signed-in dealership and printer checks are still needed. No actual customer records used in testing.

The official PDF, pdf-lib 1.17.1 and license and transparent print logo are vendored in staff/assets and staff/vendor. No customer data goes to an outside PDF service. Source fee table: https://www.oregon.gov/odot/dmv/pages/fees/vehicle.aspx . On change of state form revision, verify fields and appearances again.
