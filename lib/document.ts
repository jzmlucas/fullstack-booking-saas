export function normalizeCpfCnpj(value: string): string {
  return value.replace(/\D/g, "");
}

function allSameDigits(value: string): boolean {
  return /^(\d)\1+$/.test(value);
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpfCnpj(value);
  if (cpf.length !== 11 || allSameDigits(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;
  if (digit !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;
  return digit === Number(cpf[10]);
}

export function isValidCnpj(value: string): boolean {
  const cnpj = normalizeCpfCnpj(value);
  if (cnpj.length !== 14 || allSameDigits(cnpj)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const calc = (weights: number[]) => {
    const sum = weights.reduce((total, weight, i) => total + Number(cnpj[i]) * weight, 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  return calc(weights1) === Number(cnpj[12]) && calc(weights2) === Number(cnpj[13]);
}

export function isValidCpfCnpj(value: string): boolean {
  const normalized = normalizeCpfCnpj(value);
  return normalized.length === 11 ? isValidCpf(normalized) : normalized.length === 14 ? isValidCnpj(normalized) : false;
}
