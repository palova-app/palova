import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { serializableTx, isSerializationConflict } from '../serializable';

const p2034 = () =>
  new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });

describe('isSerializationConflict', () => {
  it('reconnaît P2034 et les codes Postgres 40001/40P01', () => {
    expect(isSerializationConflict(p2034())).toBe(true);
    expect(isSerializationConflict({ code: '40001' })).toBe(true);
    expect(isSerializationConflict({ code: '40P01' })).toBe(true);
  });
  // Forme RÉELLE relevée sur Postgres le 2026-10-14 (test sur vraie base) : avec le driver
  // adapter de Prisma 7, ni `code` ni P2034 — le code Postgres est rangé dans `cause`.
  it('reconnaît le conflit tel que le renvoie le driver adapter (Prisma 7)', () => {
    const driverError = (originalCode: string, kind: string) =>
      Object.assign(new Error(kind), { name: 'DriverAdapterError', cause: { originalCode, kind } });
    expect(isSerializationConflict(driverError('40001', 'TransactionWriteConflict'))).toBe(true);
    expect(isSerializationConflict(driverError('40P01', 'postgres'))).toBe(true);
    expect(isSerializationConflict(driverError('23505', 'UniqueConstraintViolation'))).toBe(false);
  });
  it('retries raw query serialization conflicts', () => {
    expect(isSerializationConflict({code:'P2010',meta:{code:'40001'}})).toBe(true);
    expect(isSerializationConflict({code:'P2010',meta:{code:'40P01'}})).toBe(true);
    expect(isSerializationConflict({code:'P2010',meta:{code:'23505'}})).toBe(false);
  });
  // Forme RÉELLE d'un `$queryRaw … FOR UPDATE` en conflit, relevée sur Postgres le 2026-12-28.
  it('reconnaît le conflit d’une requête brute sous Prisma 7', () => {
    const raw = (originalCode: string) => ({ code: 'P2010', meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode } } } });
    expect(isSerializationConflict(raw('40001'))).toBe(true);
    expect(isSerializationConflict(raw('23505'))).toBe(false);
  });
  it('ignore les autres erreurs', () => {
    expect(isSerializationConflict(new Error('SLOT_NO_LONGER_AVAILABLE'))).toBe(false);
    expect(isSerializationConflict(null)).toBe(false);
  });
});

describe('serializableTx', () => {
  beforeEach(() => prismaMock.$transaction.mockReset());

  it('exécute la transaction et renvoie son résultat (1 tentative si succès)', async () => {
    prismaMock.$transaction.mockResolvedValue('ok' as any);
    await expect(serializableTx(async () => 'ok')).resolves.toBe('ok');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejoue sur conflit de sérialisation puis réussit', async () => {
    prismaMock.$transaction
      .mockRejectedValueOnce(p2034())
      .mockResolvedValueOnce('ok' as any);
    await expect(serializableTx(async () => 'ok', { maxAttempts: 4 })).resolves.toBe('ok');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
  });

  it('ne rejoue JAMAIS sur une erreur métier', async () => {
    prismaMock.$transaction.mockRejectedValue(new Error('SLOT_NO_LONGER_AVAILABLE'));
    await expect(serializableTx(async () => 'x')).rejects.toThrow('SLOT_NO_LONGER_AVAILABLE');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });

  it('abandonne après maxAttempts si le conflit persiste (relance la dernière erreur)', async () => {
    prismaMock.$transaction.mockRejectedValue(p2034());
    await expect(serializableTx(async () => 'x', { maxAttempts: 3 })).rejects.toThrow('write conflict');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(3);
  });

  it('passe isolationLevel Serializable et le timeout au $transaction', async () => {
    prismaMock.$transaction.mockResolvedValue(undefined as any);
    await serializableTx(async () => undefined, { timeout: 10_000 });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 },
    );
  });
});
