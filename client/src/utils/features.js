// Vendor marketplace (Milestone 4) stays hidden unless the build sets
// VITE_VENDOR_MARKETPLACE_ENABLED=true. The API has its own matching switch.
export const vendorMarketplaceEnabled = import.meta.env.VITE_VENDOR_MARKETPLACE_ENABLED === 'true'
