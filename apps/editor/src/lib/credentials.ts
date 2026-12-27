/** 与网关一致：用户名 2–32 个字符，密码 6–64 位。 */
export function signUpProblem(username: string, password: string): "app.usernameLength" | "app.passwordLength" | null {
  const name = [...username.trim()].length;
  if (name < 2 || name > 32) {
    return "app.usernameLength";
  }
  if (!passwordLengthOk(password)) {
    return "app.passwordLength";
  }
  return null;
}

export function passwordLengthOk(password: string): boolean {
  return password.length >= 6 && password.length <= 64;
}
