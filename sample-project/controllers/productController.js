const store = require('../data/store');

function listProducts(req, res) {
  res.status(200).json({ products: store.products.all() });
}

function createProduct(req, res) {
  const product = store.products.create({ name: req.body.name, price: req.body.price });
  res.status(201).json({ message: 'Product created', product });
}

module.exports = { listProducts, createProduct };
