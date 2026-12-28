import { Matches } from 'class-validator';

// A canonical 32-byte base64url secret ends with two zero padding bits.
export const challengeToken =
  /^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}\.[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export class ChallengeLinkDto {
  @Matches(challengeToken)
  token: string;
}
