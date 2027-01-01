// Shows that the variable is there when webpack gets its config, without
// printing it. Only a length, which is not in the plugin's messages either.
module.exports = function () {
  const { length } = process.env.CONTOSO_UPLOAD_TOKEN ?? '';
  console.log(`webpack sees ${length} characters`);
};
