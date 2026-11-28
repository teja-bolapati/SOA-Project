export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Apothecary Express — PS007 E-Pharmaceutical Supply Chain API Gateway',
    version: '2.0.0',
    description:
      'Single-entry API Gateway routing 9 microservices: User, Medicine (FEFO), Order, Payment, Supplier/Procurement, Warehouse/QC/Recall, and Delivery.',
  },
  servers: [{ url: '/api', description: 'API Gateway' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  paths: {
    '/health': { get: { summary: 'Gateway & database health check', responses: { '200': { description: 'UP' } } } },
    '/discovery/services': { get: { summary: 'Eureka service registry status (9 services)', responses: { '200': { description: 'OK' } } } },
    '/users/register': { post: { summary: 'Register customer (unique email & phone)', responses: { '201': { description: 'Created' } } } },
    '/users/login': { post: { summary: 'Authenticate and receive JWT token', responses: { '200': { description: 'OK' } } } },
    '/medicines': { get: { summary: 'List active medicines with live FEFO availability', responses: { '200': { description: 'OK' } } } },
    '/medicines/{id}/reserve': { post: { summary: 'Atomically reserve FEFO non-expired approved stock', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Reserved' }, '409': { description: 'Insufficient stock' } } } },
    '/suppliers': { get: { summary: 'List pharmaceutical suppliers & performance', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/procurement/orders': { post: { summary: 'Generate PO for approved supplier', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/warehouses/receive-po': { post: { summary: 'Receive PO items & create inspected batches', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Received' } } } },
    '/warehouses/transfers': { post: { summary: 'Create warehouse-to-warehouse transfer', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/recalls': { post: { summary: 'Initiate medicine batch recall & quarantine stock', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/orders': { post: { summary: 'Place idempotent order & reserve all items atomically', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/orders/{id}/verify-rx': { put: { summary: 'Pharmacist approve/reject prescription', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Reviewed' } } } },
    '/payments': { post: { summary: 'Process payment & confirm/release stock', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Processed' } } } },
    '/deliveries': { post: { summary: 'Create shipment & assign delivery partner', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/admin/reports/{type}': { get: { summary: 'Export CSV/JSON enterprise reports', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
  },
};
