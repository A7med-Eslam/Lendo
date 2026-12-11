'use strict';
// ai.study = للمذاكرة | ai.chat = للدردشة. مفاتيح منفصلة لكل واحد.
const routers = {};
const get = (scope) => routers[scope] || (routers[scope] = require('./router').createRouter(scope));

module.exports = {
  get study() { return get('study'); },
  get chat() { return get('chat'); },
};
