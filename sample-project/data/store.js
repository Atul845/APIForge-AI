// Simple in-memory data store so the sample API is fully functional
// without requiring a database (per project spec section 18).
let users = [
  { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' },
  { id: 2, name: 'Grace Hopper', email: 'grace@example.com' }
];
let products = [
  { id: 1, name: 'Mechanical Keyboard', price: 89.99 },
  { id: 2, name: 'USB-C Hub', price: 34.5 }
];
let orders = [{ id: 1, userId: 1, productIds: [1, 2], status: 'pending' }];

let nextUserId = 3;
let nextProductId = 3;
let nextOrderId = 2;

module.exports = {
  users: {
    all: () => users,
    find: (id) => users.find((u) => u.id === Number(id)),
    create: (data) => {
      const user = { id: nextUserId++, ...data };
      users.push(user);
      return user;
    },
    update: (id, data) => {
      const idx = users.findIndex((u) => u.id === Number(id));
      if (idx === -1) return null;
      users[idx] = { ...users[idx], ...data };
      return users[idx];
    },
    remove: (id) => {
      const idx = users.findIndex((u) => u.id === Number(id));
      if (idx === -1) return false;
      users.splice(idx, 1);
      return true;
    }
  },
  products: {
    all: () => products,
    find: (id) => products.find((p) => p.id === Number(id)),
    create: (data) => {
      const product = { id: nextProductId++, ...data };
      products.push(product);
      return product;
    }
  },
  orders: {
    all: () => orders,
    find: (id) => orders.find((o) => o.id === Number(id)),
    create: (data) => {
      const order = { id: nextOrderId++, status: 'pending', ...data };
      orders.push(order);
      return order;
    }
  }
};
