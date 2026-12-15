// Adds build-time switches on top of app.json.
//   STROP_ALLOW_HTTP=1  lets a test build talk to a plain http server (the CI backend).
//   STROP_BUILD_NUMBER  sets Android versionCode and iOS buildNumber, so each build can replace the last.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = ({ config }) => {
  const allowHttp = process.env.STROP_ALLOW_HTTP === "1";
  const build = Number(process.env.STROP_BUILD_NUMBER || 0);
  if (build > 0) {
    config.android = { ...config.android, versionCode: build };
    config.ios = { ...config.ios, buildNumber: String(build) };
  }
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = allowHttp ? "true" : "false";
    return c;
  });
};
