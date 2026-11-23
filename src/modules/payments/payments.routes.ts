import { Router } from 'express';
import { PaymentsController } from './payments.controller';
import { authenticate } from '../../middleware/authenticate';
import { validateRequest } from '../../middleware/validate-request';
import { recordPaymentSchema } from './payments.validation';

const router = Router();

router.use(authenticate);

router.get('/', PaymentsController.list);
router.post('/', validateRequest(recordPaymentSchema), PaymentsController.create);
router.get('/:id', PaymentsController.getById);

export default router;
