const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const validate = require('../middleware/validate');
const { createOrderSchema } = require('../schemas/orderSchema');

router.post('/', validate(createOrderSchema), orderController.createOrder);
router.get('/:id', orderController.getOrder);

module.exports = router;
