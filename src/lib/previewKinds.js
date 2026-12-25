'use strict';

const OFFICE_LIMIT = 80 * 1024 * 1024;
const MODEL_LIMIT = 200 * 1024 * 1024;

const OFFICE_KINDS = [
  ['document', /\.(?:docx|docm|dotx|odt|ott)$/i],
  ['sheets', /\.(?:xlsx|xlsm|xltx|ods|ots)$/i],
  ['slides', /\.(?:pptx|pptm|ppsx|odp|otp)$/i],
];
const MODELS = /\.(stl|obj|glb|ply|3mf)$/i;

function officeKind(filename, bytes = 0) {
  if (Number(bytes) > OFFICE_LIMIT) return null;
  const match = OFFICE_KINDS.find(([, pattern]) => pattern.test(filename));
  return match ? match[0] : null;
}

function modelFormat(filename, bytes = 0) {
  const match = Number(bytes) <= MODEL_LIMIT && MODELS.exec(filename);
  return match ? match[1].toLowerCase() : null;
}

module.exports = { OFFICE_LIMIT, MODEL_LIMIT, officeKind, modelFormat };
