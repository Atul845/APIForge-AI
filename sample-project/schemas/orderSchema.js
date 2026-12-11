const Joi = require('joi');

const createOrderSchema = Joi.object({
  userId: Joi.number().required(),
  productIds: Joi.array().items(Joi.number()).min(1).required()
});

module.exports = { createOrderSchema };
