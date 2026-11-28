export type UserRole =
  | 'ADMIN'
  | 'CUSTOMER'
  | 'PHARMACIST'
  | 'WAREHOUSE_MANAGER'
  | 'SUPPLIER'
  | 'DELIVERY_PARTNER';

export interface SavedAddress {
  id: string;
  label: string;
  line1: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface UserProfile {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  phone: string;
  savedAddresses: SavedAddress[];
  active?: boolean;
  createdAt?: string;
}

export interface MedicineBatch {
  id: number;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  warehouseLocation: string;
  qualityStatus?: 'APPROVED' | 'QUARANTINED' | 'RECALLED' | 'DISPOSED' | string;
  isExpired: boolean;
  version: number;
}

export interface Medicine {
  id: number;
  name: string;
  genericName: string;
  brand: string;
  category: string;
  description: string;
  manufacturer: string;
  dosagePackaging: string;
  unitPrice: number;
  minStockLevel: number;
  prescriptionRequired: boolean;
  imageUrl: string;
  active: boolean;
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  expiredQuantity: number;
  quarantinedQuantity?: number;
  earliestExpiryDate: string | null;
  warehouseLocations: string[];
  stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRED';
  batches?: MedicineBatch[];
}

export interface CartItem {
  medicine: Medicine;
  quantity: number;
}

export interface OrderItem {
  id: number;
  medicineId: number;
  medicineName: string;
  brand: string;
  genericName: string;
  imageUrl: string;
  batchId: number;
  batchNumber: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  prescriptionRequired: boolean;
}

export interface OrderTimelineEntry {
  id: number;
  status: string;
  note: string;
  actor: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: number;
  transactionId: string;
  amount: number;
  method: 'UPI' | 'DEBIT_CARD' | 'CREDIT_CARD' | 'NET_BANKING' | 'COD';
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUNDED';
  maskedReference: string;
  failureReason?: string;
  createdAt: string;
}

export interface PrescriptionReview {
  id: number;
  order_id: number;
  status: string;
  remarks: string;
  reviewed_by: string;
  created_at: string;
}

export interface ShipmentSummary {
  id: number;
  shipment_number: string;
  order_id: number;
  tracking_number: string;
  delivery_partner_id: number | null;
  delivery_partner_name: string;
  package_details: string;
  dispatch_date: string;
  status: 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'DELIVERY_FAILED';
  proof_of_delivery: string;
  delivered_at: string;
  is_simulated: number;
}

export interface Order {
  id: number;
  orderNumber: string;
  customerId: number;
  customerName: string;
  customerEmail: string;
  idempotencyKey: string;
  subtotal: number;
  tax: number;
  shippingFee: number;
  totalAmount: number;
  paymentStatus: 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUNDED';
  orderStatus: string;
  deliveryAddress: {
    recipientName: string;
    phone: string;
    line1: string;
    city: string;
    state: string;
    postalCode: string;
  };
  prescriptionFileName: string;
  prescriptionStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED';
  prescriptionRemarks: string;
  prescriptionVerified: boolean;
  prescriptionVerifiedBy: string;
  prescriptionReviews?: PrescriptionReview[];
  shipment?: ShipmentSummary | null;
  trackingNumber: string;
  carrier: string;
  estimatedDelivery: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  timeline: OrderTimelineEntry[];
  payment: PaymentRecord | null;
}

export interface Supplier {
  id: number;
  userId: number | null;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  licenseNumber: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  medicinesSupplied: string[];
  isDemo: boolean;
  active: boolean;
  createdAt: string;
  verifications: Array<{
    id: number;
    status: string;
    remarks: string;
    reviewed_by: string;
    created_at: string;
  }>;
  performance: {
    totalOrders: number;
    completedOrders: number;
    delayedDeliveries: number;
    rejectedDeliveries: number;
    onTimeRate: number;
  };
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  address: string;
  city: string;
  manager_name: string;
  capacity: number;
  contact_phone: string;
  active: boolean;
  physicalStock: number;
  reservedStock: number;
  batchCount: number;
}

export interface PurchaseRequest {
  id: number;
  request_number: string;
  medicine_id: number;
  medicine_name: string;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  requested_qty: number;
  current_stock: number;
  required_delivery_date: string;
  status: 'OPEN' | 'CONVERTED' | 'REJECTED';
  requested_by: string;
  notes: string;
  created_at: string;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  supplier_id: number;
  supplier_name: string;
  supplier_verification: string;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  supplier_ack_status: 'PENDING' | 'ACKNOWLEDGED' | 'DISPATCHED' | 'REJECTED';
  dispatch_info: string;
  total_amount: number;
  expected_delivery_date: string;
  actual_delivery_date: string;
  created_by: string;
  approved_by: string;
  created_at: string;
  items: Array<{
    id: number;
    po_id: number;
    medicine_id: number;
    medicine_name: string;
    ordered_qty: number;
    received_qty: number;
    damaged_qty: number;
    unit_cost: number;
  }>;
}

export interface WarehouseTransfer {
  id: number;
  transfer_number: string;
  source_warehouse: string;
  dest_warehouse: string;
  medicine_id: number;
  medicine_name: string;
  source_batch_id: number;
  batch_number: string;
  quantity: number;
  status: 'REQUESTED' | 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';
  requested_by: string;
  dispatched_at: string;
  received_at: string;
  created_at: string;
}

export interface MedicineRecall {
  id: number;
  recall_number: string;
  medicine_id: number;
  medicine_name: string;
  batch_id: number;
  batch_number: string;
  warehouse_location: string;
  total_quantity: number;
  reason: string;
  severity: 'CLASS_I' | 'CLASS_II' | 'CLASS_III';
  status: 'ACTIVE' | 'RESOLVED';
  affected_orders_count: number;
  resolution_notes: string;
  initiated_by: string;
  resolved_by: string;
  created_at: string;
  resolved_at: string;
}

export interface ShipmentRecord extends ShipmentSummary {
  order_number: string;
  customer_id: number;
  customer_name: string;
  customer_phone: string;
  order_status: string;
  total_amount: number;
  deliveryAddress: {
    recipientName?: string;
    phone?: string;
    line1?: string;
    city?: string;
    state?: string;
    postalCode?: string;
  };
  isSimulated: boolean;
}

export interface ReturnRequest {
  id: number;
  return_number: string;
  order_id: number;
  order_number?: string;
  customer_id: number;
  medicine_id: number;
  medicine_name: string;
  quantity: number;
  reason: string;
  evidence_file_name: string;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
  resolution_note: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  user_id: number | null;
  target_role: string | null;
  title: string;
  message: string;
  category: string;
  is_read: number;
  created_at: string;
}

export interface AdminAnalytics {
  summary: {
    totalMedicines: number;
    totalCustomers: number;
    totalSuppliers: number;
    totalWarehouses: number;
    totalOrders: number;
    pendingOrders: number;
    availableStock: number;
    reservedStock: number;
    lowStockMedicines: number;
    expiringMedicines: number;
    totalRevenue: number;
    pendingPurchaseOrders: number;
    totalProcurementCost: number;
  };
  charts: {
    dailyOrders: Array<{ date: string; orders: number; revenue: number }>;
    monthlyRevenue: Array<{ month: string; revenue: number; transactions: number }>;
    categoryDistribution: Array<{ category: string; medicines: number; availableStock: number }>;
    inventoryAvailability: Array<{ name: string; available: number; reserved: number; expired: number }>;
    orderStatusDistribution: Array<{ status: string; count: number }>;
    topSellingMedicines: Array<{ name: string; unitsSold: number; revenue: number }>;
    paymentRates: Array<{ status: string; count: number }>;
    warehouseStock: Array<{ warehouse: string; available: number; reserved: number }>;
  };
}
