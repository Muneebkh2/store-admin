/** Shared API contract for counterdesk/v1. Only the Orchestrator edits this file. */

/** Money is always a decimal string in store currency, e.g. "12.50". Dates are ISO 8601 UTC ("2026-01-31T10:00:00Z") or null. */
export type Money = string;
export type ISODate = string;

/** Every list endpoint. No total counts: hasMore + opaque nextCursor. */
export interface ListResponse<T> {
	items: T[];
	nextCursor: string | null;
	hasMore: boolean;
}

/** Error body is a WP_Error: { code, message, data: { status, current? } }. */
export interface ApiErrorBody {
	code: string;
	message: string;
	data?: { status?: number; current?: unknown };
}

export interface Address {
	firstName: string; lastName: string; company: string;
	address1: string; address2: string; city: string; state: string;
	postcode: string; country: string; email?: string; phone?: string;
}

/* ---------- Orders ---------- */
export interface OrderRow {
	id: number; number: string;
	/** Status slug WITHOUT the "wc-" prefix. */
	status: string;
	statusLabel: string;
	/** "shop_order" or a custom type; non shop_order rows open classicUrl. */
	type: string;
	customerName: string; customerEmail: string;
	/** 0 for guests. */
	customerId: number;
	total: Money; currency: string; itemCount: number;
	paymentMethodTitle: string;
	dateCreated: ISODate | null;
	/** Send back as expectedModified on writes. */
	dateModified: ISODate | null;
	classicUrl: string;
}
export interface OrderLine {
	id: number; productId: number; variationId: number; name: string; sku: string;
	quantity: number; refundedQuantity: number; subtotal: Money; total: Money; imageUrl: string | null;
}
export interface OrderNote {
	id: number; content: string; author: string; dateCreated: ISODate | null;
	/** true = emailed to the customer. */
	customerNote: boolean;
}
export interface OrderDetail extends OrderRow {
	billing: Address; shipping: Address;
	lines: OrderLine[];
	shippingMethod: string; customerMessage: string;
	subtotal: Money; discountTotal: Money; shippingTotal: Money; feeTotal: Money; taxTotal: Money; refundedTotal: Money;
	datePaid: ISODate | null; dateCompleted: ISODate | null;
	notes: OrderNote[];
	refund: RefundInfo;
	refunds: RefundEntry[]; // newest first
}
export interface RefundItem {
	/** Order item id. */
	id: number; kind: 'line' | 'shipping' | 'fee'; name: string;
	/** Still refundable. Always 1 for shipping and fees. */
	quantity: number;
	/** Still refundable, tax included. */
	total: Money;
}
export interface RefundInfo {
	/** false when the order was never paid or nothing is left to refund. */
	allowed: boolean;
	remaining: Money;
	/** Name of the payment provider when it can send the money back itself, else null. */
	gateway: string | null;
	items: RefundItem[];
}
export interface RefundEntry {
	id: number; amount: Money; reason: string; author: string; dateCreated: ISODate | null;
	/** true = the payment provider sent the money; false = recorded only. */
	viaGateway: boolean;
}
export interface RefundSelection { id: number; quantity: number }
export interface RefundQuote { amount: Money }
export interface RefundRequest {
	/** Refund these items, or leave empty to refund a custom amount. */
	items: RefundSelection[];
	/** The amount staff confirmed. With items it must equal the server's own quote. */
	amount: Money;
	reason: string;
	/** Only with items. */
	restock: boolean;
	/** gateway moves real money. manual only records the refund. */
	method: 'gateway' | 'manual';
	expectedModified: ISODate | null;
	/** OrderDetail.refundedTotal as staff saw it. Stops a double refund. */
	expectedRefunded: Money;
}
export type OrderPeriod = 'today' | 'last7' | 'last30';
export interface OrderListParams {
	status?: string; search?: string; paymentMethod?: string;
	/** Rolling range in the store timezone, today included. Not together with dateFrom/dateTo. */
	period?: OrderPeriod;
	dateFrom?: string; dateTo?: string; // YYYY-MM-DD, store timezone
	cursor?: string; perPage?: number;
}
export interface OrderUpdate { status?: string; expectedModified: ISODate | null }
export interface BulkStatusRequest { ids: number[]; status: string }
export interface BulkResult { updated: number[]; failed: { id: number; message: string }[] }

/** One batch. The client asks again with nextCursor and joins the pieces. */
export interface OrderExportBatch { csv: string; count: number; nextCursor: string | null; hasMore: boolean }

/** Private to the staff member who saved it. */
export interface SavedView { id: string; name: string; filters: Omit< OrderListParams, 'cursor' | 'perPage' > }

/* ---------- Products and inventory ---------- */
export type StockStatus = 'instock' | 'outofstock' | 'onbackorder';
export interface ProductRow {
	id: number;
	/** 0 unless this row is a variation (inventory only). */
	parentId: number;
	name: string; sku: string; type: string; status: string;
	price: Money; regularPrice: Money; salePrice: Money;
	/** false for variable/grouped products: price is not editable inline. */
	priceEditable: boolean;
	manageStock: boolean; stockQuantity: number | null; stockStatus: StockStatus;
	lowStockThreshold: number; isLowStock: boolean;
	categories: string[]; imageUrl: string | null;
	dateModified: ISODate | null; classicUrl: string;
}
export interface ProductListParams {
	search?: string; status?: string; stockStatus?: StockStatus; category?: number;
	cursor?: string; perPage?: number;
}
export interface ProductUpdate {
	regularPrice?: Money; salePrice?: Money; status?: 'publish' | 'draft' | 'private';
	expectedModified: ISODate | null;
}
export interface InventoryListParams { search?: string; filter?: 'all' | 'low' | 'out'; cursor?: string; perPage?: number }
/** Stock edits are relative, never absolute. delta is a non-zero integer. */
export interface StockAdjustRequest { delta: number; reason?: string }
export interface StockAdjustResult { product: ProductRow; entry: StockLogEntry }
export interface StockLogEntry {
	id: number; productId: number; productName: string; sku: string;
	delta: number; quantityAfter: number; reason: string; userName: string; dateCreated: ISODate;
}

/* ---------- Customers ---------- */
export interface CustomerRow {
	/** wc_customer_lookup.customer_id: includes guests. NOT a WP user id. */
	id: number;
	/** null for guests. */
	userId: number | null;
	name: string; email: string; city: string; country: string;
	orderCount: number; totalSpent: Money; lastOrder: ISODate | null; registered: ISODate | null;
}
export interface CustomerDetail extends CustomerRow {
	averageOrder: Money; billing: Address | null; shipping: Address | null;
	recentOrders: OrderRow[]; // newest 10
	classicUrl: string | null;
}
export type CustomerSegment = 'all' | 'new' | 'returning' | 'top';
export interface CustomerListParams { search?: string; segment?: CustomerSegment; cursor?: string; perPage?: number }

/* ---------- Home ---------- */
export interface HomeSummary {
	today: { sales: Money; orders: number };
	yesterday: { sales: Money; orders: number };
	/** Last 7 days, oldest first, store timezone. */
	week: { date: string; sales: Money; orders: number }[];
	needsAction: { processing: number; onHold: number; pending: number; failed: number };
	lowStock: ProductRow[]; // up to 5
	recentOrders: OrderRow[]; // up to 8
}

/* ---------- Search ---------- */
export interface SearchHit {
	kind: 'order' | 'product' | 'customer'; id: number;
	title: string; subtitle: string;
	/** Hash route path, e.g. "/orders/12" or "/products/7". */
	path: string | null; url: string | null;
}
export interface SearchResponse { hits: SearchHit[] }

/* ---------- Product editor ---------- */
export interface ImageRef {
	/** Attachment id. */
	id: number; url: string; thumbnail: string; alt: string; name: string;
}
export interface ProductAttribute {
	/** Global attribute taxonomy ("pa_size"), or "" for an attribute of this product only. */
	taxonomy: string; name: string; options: string[]; visible: boolean; variation: boolean;
}
/** Every field the editor can change. Prices and sizes are decimal strings, "" = not set. */
export interface ProductFields {
	name: string; slug: string; type: 'simple' | 'variable';
	/** pending and future can be read and left, not chosen. */
	status: 'publish' | 'draft' | 'private' | 'pending' | 'future';
	/** Stored HTML as it is for users with unfiltered_html, otherwise safe HTML. Show it only as text or in a sandbox. */
	description: string; shortDescription: string;
	sku: string; regularPrice: Money; salePrice: Money;
	/** Store-timezone days, YYYY-MM-DD, or "". */
	saleFrom: string; saleTo: string;
	taxStatus: 'taxable' | 'shipping' | 'none'; taxClass: string;
	manageStock: boolean;
	/** Used only while manageStock is false. */
	stockStatus: StockStatus;
	backorders: 'no' | 'notify' | 'yes';
	/** null = store default. */
	lowStockAmount: number | null;
	virtual: boolean; weight: string; length: string; width: string; height: string; shippingClass: string; // slug
	categoryIds: number[]; tags: string[]; featured: boolean; catalogVisibility: 'visible' | 'catalog' | 'search' | 'hidden';
	/** First one is the main image. Only ids are read on write. */
	images: ImageRef[];
	attributes: ProductAttribute[];
}
export interface ProductDetail extends ProductFields {
	id: number; row: ProductRow; permalink: string; classicUrl: string; dateModified: ISODate | null;
	stockQuantity: number | null;
	/** false for grouped, external, subscription and other types: show row and classicUrl only. */
	editable: boolean;
	/** Descriptions with content this user may not write: saving a change to them removes it. */
	restrictedHtml: ( 'description' | 'shortDescription' )[];
	canPublish: boolean; canDelete: boolean;
}
export interface ProductSave extends Partial< Omit< ProductFields, 'images' > > {
	images?: Pick< ImageRef, 'id' >[];
	/** Required on PUT. */
	expectedModified?: ISODate | null;
	/** Only on create, when manageStock is true. Later changes go through /inventory/{id}/adjust. */
	initialStock?: number;
}
export interface ProductVariation {
	id: number; label: string; // "Small, Red"
	attributes: { name: string; option: string }[]; // option "" = any
	enabled: boolean; sku: string; regularPrice: Money; salePrice: Money;
	manageStock: boolean; stockQuantity: number | null; stockStatus: StockStatus;
	image: ImageRef | null; dateModified: ISODate | null;
}
export interface VariationSave {
	id: number; expectedModified: ISODate | null;
	enabled?: boolean; sku?: string; regularPrice?: Money; salePrice?: Money; manageStock?: boolean; stockStatus?: StockStatus;
	imageId?: number; // 0 removes it
	/** Relative, like every stock edit. Applied after manageStock. */
	stockDelta?: number;
}
export interface VariationSaveResult { variations: ProductVariation[]; failed: { id: number; code: string; message: string }[] }

/* ---------- Order editor ---------- */
export interface OrderProductHit {
	productId: number; variationId: number; name: string; sku: string; price: Money;
	stockQuantity: number | null; stockStatus: StockStatus; imageUrl: string | null;
}
export interface OrderCustomerHit { userId: number; name: string; email: string; billing: Address; shipping: Address }
export interface Country { code: string; name: string; states: { code: string; name: string }[] }
export interface OrderEditor {
	order: OrderDetail;
	/** Items can change only while WooCommerce says the order is editable (pending, on hold). */
	itemsEditable: boolean;
	lines: { id: number; name: string; sku: string; imageUrl: string | null; quantity: number; unitPrice: Money; total: Money }[];
	extras: { id: number; kind: 'shipping' | 'fee'; name: string; total: Money }[];
}
/** The whole wanted state: an existing line or extra that is missing here is removed. Prices exclude tax. */
export interface OrderItemsSave {
	expectedModified: ISODate | null;
	lines: ( { id: number; quantity: number; unitPrice: Money } | { productId: number; variationId: number; quantity: number; unitPrice?: Money } )[];
	extras: { id?: number; kind: 'shipping' | 'fee'; name: string; total: Money }[];
}
export interface OrderDetailsSave { expectedModified: ISODate | null; billing?: Address; shipping?: Address; customerMessage?: string }
export interface OrderCreate {
	/** 0 = guest. */
	customerId: number; billing: Address; shipping: Address; customerMessage: string;
	lines: { productId: number; variationId: number; quantity: number; unitPrice?: Money }[];
	extras: OrderItemsSave[ 'extras' ];
	/** pending sends no email by itself. */
	status: 'pending' | 'processing' | 'on-hold';
}

/* ---------- Shipments (WooCommerce Order Fulfillments) ---------- */
export interface ShippingProvider { id: string; name: string }
export interface Shipment {
	id: number; shipped: boolean; dateShipped: ISODate | null; dateUpdated: ISODate | null;
	items: { itemId: number; name: string; quantity: number }[];
	provider: string; providerName: string; trackingNumber: string; trackingUrl: string;
}
export interface ShipmentInfo {
	/** false while the WooCommerce feature is off. canEnable: this user may switch it on. */
	enabled: boolean; canEnable: boolean;
	shipments: Shipment[];
	/** Shippable items not in any shipment yet, after refunds. Virtual products are left out. */
	remaining: { itemId: number; name: string; sku: string; imageUrl: string | null; quantity: number }[];
	providers: ShippingProvider[];
}
export interface ShipmentSave {
	items: { itemId: number; quantity: number }[];
	provider: string; trackingNumber: string; trackingUrl: string;
	notifyCustomer: boolean;
	/** Also mark the order completed. The server refuses it while items remain unshipped. */
	completeOrder: boolean;
	expectedModified: ISODate | null;
}

/* ---------- Extension compatibility ---------- */
export type CompatTier = 'native' | 'bridged' | 'classic';
export interface CompatPlugin {
	file: string; name: string; version: string; tier: CompatTier;
	/** What it adds, e.g. "2 order actions", "Box on the product page: Size guide". */
	findings: string[]; advice: string;
}
export interface CompatReport { plugins: CompatPlugin[]; wooVersion: string; testedWooVersion: string; untested: boolean; scan: { scannedAt: ISODate | null; complete: boolean; url: string } }
/** Things other plugins add to one record that Counterdesk cannot show. */
export interface ExtensionNotice { plugins: string[]; boxes: string[]; classicUrl: string }
export interface ExtensionAction { id: string; label: string }

/* ---------- Per-user preferences and notices ---------- */
export interface Preferences { openOrdersHere: boolean; openProductsHere: boolean }
export interface AdminNotice { id: string; tone: 'info' | 'success' | 'warning' | 'error'; text: string; links: { label: string; url: string }[] }

/* ---------- Boot data: window.counterdesk ---------- */
export interface BootData {
	version: string; storeName: string; userName: string;
	currency: string; locale: string; timezone: string; // locale is BCP 47
	adminUrl: string; // ends with "/"
	orderStatuses: { slug: string; label: string; sendsEmail: boolean }[];
	paymentMethods: { id: string; title: string }[];
	productCategories: { id: number; name: string }[];
	caps: { orders: boolean; products: boolean; customers: boolean; publishProducts: boolean; upload: boolean; manage: boolean };
	taxClasses: { slug: string; name: string }[]; // standard is ""
	shippingClasses: { slug: string; name: string }[];
	globalAttributes: { taxonomy: string; name: string; options: string[] }[];
	units: { weight: string; dimension: string };
	stockManaged: boolean; taxesEnabled: boolean; baseCountry: string;
	maxUploadBytes: number;
	loginUrl: string;
	storeAddress: string; // plain text, lines split by \n
	links: { store: string; classicOrders: string; classicProducts: string; coupons: string; analytics: string; settings: string; wordpress: string };
}
declare global { interface Window { counterdesk: BootData } }
