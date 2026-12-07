export interface FindController {
  next: () => void;
  previous: () => void;
}

export interface FindCount {
  current: number;
  total: number;
}
