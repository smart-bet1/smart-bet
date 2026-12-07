/**
 * The header the web app uses to tell the API which client a request came from. A dedicated name,
 * so nothing a proxy appends to x-forwarded-for can change the address the API rate-limits by.
 */
export const FORWARDED_CLIENT_IP_HEADER = "x-smart-bet-client-ip";
