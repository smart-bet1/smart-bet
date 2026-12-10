export abstract class Refusal<P extends string> extends Error {
  readonly problem: P;

  constructor(problem: P, message: string) {
    super(message);
    this.problem = problem;
  }
}
