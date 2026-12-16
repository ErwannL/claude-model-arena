// charge les scripts du film dans le contexte Node (pour tests rapides)
const vm = require('vm'), fs = require('fs'), path = require('path');
module.exports = function (files) {
  for (const f of files) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), { filename: f });
};
