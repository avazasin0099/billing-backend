import { Router } from 'express';
import { PartiesController } from './parties.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validateRequest } from '../../middleware/validate-request';
import { UserRole } from '../../shared/constants';
import {
  createCustomerSchema,
  updateCustomerSchema,
  createSupplierSchema,
  updateSupplierSchema,
  partyIdSchema,
} from './parties.validation';

const router = Router();

router.use(authenticate);

const managers = authorize([UserRole.OWNER, UserRole.MANAGER]);

// Customers
router.get('/customers', PartiesController.listCustomers);
router.post('/customers', validateRequest(createCustomerSchema), PartiesController.createCustomer);
router.get('/customers/:id/ledger', validateRequest(partyIdSchema), PartiesController.getCustomerLedger);
router.patch('/customers/:id', managers, validateRequest(updateCustomerSchema), PartiesController.updateCustomer);
router.delete('/customers/:id', managers, validateRequest(partyIdSchema), PartiesController.deleteCustomer);

// Suppliers
router.get('/suppliers', PartiesController.listSuppliers);
router.post('/suppliers', validateRequest(createSupplierSchema), PartiesController.createSupplier);
router.get('/suppliers/:id/ledger', validateRequest(partyIdSchema), PartiesController.getSupplierLedger);
router.patch('/suppliers/:id', managers, validateRequest(updateSupplierSchema), PartiesController.updateSupplier);
router.delete('/suppliers/:id', managers, validateRequest(partyIdSchema), PartiesController.deleteSupplier);

export default router;
