const store = require('../data/store');

function listUsers(req, res) {
  res.status(200).json({ users: store.users.all() });
}

function getUser(req, res) {
  const user = store.users.find(req.params.id);
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.status(200).json({ user });
}

function createUser(req, res) {
  const user = store.users.create({ name: req.body.name, email: req.body.email });
  res.status(201).json({ message: 'User created', user });
}

function updateUser(req, res) {
  const user = store.users.update(req.params.id, req.body);
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.status(200).json({ message: 'User updated', user });
}

function deleteUser(req, res) {
  const deleted = store.users.remove(req.params.id);
  if (!deleted) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.status(204).send();
}

module.exports = { listUsers, getUser, createUser, updateUser, deleteUser };
