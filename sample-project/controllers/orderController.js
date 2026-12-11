const store = require('../data/store');

function createOrder(req, res) {
  const order = store.orders.create({ userId: req.body.userId, productIds: req.body.productIds });
  res.status(201).json({ message: 'Order created', order });
}

function getOrder(req, res) {
  const order = store.orders.find(req.params.id);
  if (!order) {
    return res.status(404).json({ message: 'Order not found' });
  }
  res.status(200).json({ order });
}

module.exports = { createOrder, getOrder };
