const Joi = require('joi');

const createProductSchema = Joi.object({
  name: Joi.string().min(2).max(150).required(),
  price: Joi.number().min(0).required()
});

module.exports = { createProductSchema };
