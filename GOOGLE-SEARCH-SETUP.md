# Dales Auto Sales: Google inventory search setup

## One-time website deployment
1. In https://github.com/travis614/dales-auto-sales/settings/pages, set Build and deployment → Source to **GitHub Actions**. Keep the verified custom domain dealsatdales.com and HTTPS settings unchanged.
2. Open Actions → Publish Dales inventory and sitemap → Run workflow on main. Verify build and deployment succeed.
3. Open https://dealsatdales.com/sitemap.xml and at least one listed vehicle URL. Verify actual vehicle title, price and details are in HTML source without JavaScript, and confirm the customer catalog and employee portal are still functional.
4. In normal use GitHub Actions rebuilds on pushes and is scheduled every 15 minutes; GitHub may delay or drop scheduled runs. Run manually for urgent changes. The customer catalog continues to query the public Supabase table live; new vehicles use their old working query URL until generated pages are deployed. Marking sold/unpublishing removes the live listing immediately and removes static pages, images and sitemap entries on the next successful build. Static copies can remain temporarily accessible; Google and external caches may retain prior public ads. Monitor Actions for failures.

## Google Search Console (free)
1. Open https://search.google.com/search-console and add a **Domain** property: dealsatdales.com.
2. Copy Google's unique DNS TXT verification value to the domain's DNS provider (Namecheap if still authoritative), host @, without changing existing DNS records. Wait for propagation, then Verify.
3. Select Sitemaps and submit https://dealsatdales.com/sitemap.xml.
4. Use URL Inspection for the homepage and one or two individual vehicle URLs, Test live URL, then Request indexing. Use https://search.google.com/test/rich-results for page markup. Google does not guarantee rich results or rankings. Monitor Pages and Performance over the following weeks.
5. Maintain the Google Business Profile website link, dealer category, current address and hours.

## Daily staff workflow
Prepare the ad in Inventory & ads; complete inspection/retail approval as applicable, add real sales photos, review public ad text and price, then use the existing manager-only **Publish to website** button. Use Publish changes after editing or repricing, Unpublish for holds, and Mark sold & queue deal for sales. Do not put acquisition costs, repair notes, customer details or private photos in the public ad fields. The builder only reads dales_public_inventory and authorized sale photos using the existing publishable key. No internal tables or service-role secrets are needed.

## Optional Merchant Center vehicle feed (not activated)
The builder can generate a TSV at /vehicle-feed.tsv with a real Google Business Profile store code. Set a repository Actions variable DALES_MERCHANT_STORE_CODE to the exact code before running the build. With no variable, no feed is published. It excludes photos that cannot be downloaded, missing/invalid-format VINs, missing mileage and invalid model years. Review Google's current vehicle ads data specification and eligibility, dealer/store matching, final pricing and images before submitting. This is a preliminary feed, not a validated Merchant Center account integration.
- https://support.google.com/merchants/answer/15312145
- https://support.google.com/merchants/answer/11544533

Standard free Shopping listings are not supported for vehicle sales. Do not activate campaigns or add advertising spend unless explicitly authorized.
