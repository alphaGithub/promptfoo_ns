# Browser context per role

Exact `context` text the web app sends with each chat message, built in
helloarrive-marketplace-ui/src/components/orca/use-orca.ts (lines 121-145) and nav-map.ts.
One file per role in loadTests.js; the file name is the role.

- customer.txt          captured from a real dev request (jim)
- agency_customer.txt   same as customer: companyType never goes into context
- provider.txt          housing provider (provider_housing group): includes Properties / Add Property
- furniture_provider.txt  furniture provider (provider_furniture group): no Properties pages
- admin.txt             MarketplaceAdmin: admin nav + admin record links

If the web app changes these strings or the nav lists, update the files to match.
