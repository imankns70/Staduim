let target;

export const tasks = { async enqueue() {} };

export const db = {
  get(...args) { return target.get(...args); },
  all(...args) { return target.all(...args); },
  run(...args) { return target.run(...args); },
  transaction(...args) { return target.transaction(...args); },
};

export function getDatabase() {
  return db;
}

export function setDatabase(database) {
  target = database;
}

export class EndpointError extends Error {
  constructor(message, parameters) {
    super(message);
    this.parameters = parameters;
  }
}
