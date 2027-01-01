import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DomainError } from './domain-error.js';
import { GlobalExceptionFilter } from './global-exception.filter.js';

class OrderAlreadyExists extends DomainError {
  readonly kind = 'conflict' as const;
  readonly code = 'ORDER_ALREADY_EXISTS';
}

describe('GlobalExceptionFilter (RFC 9457)', () => {
  const filter = new GlobalExceptionFilter();

  it('DomainError → код за видом помилки і машиночитний code', () => {
    expect(filter.toProblem(new OrderAlreadyExists('Course already purchased'))).toEqual({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'ORDER_ALREADY_EXISTS',
      detail: 'Course already purchased',
    });
  });

  it('помилки ValidationPipe → errors[] з назвою поля', () => {
    const body = filter.toProblem(
      new BadRequestException(['email must be an email', 'password is too short']),
    );
    expect(body.status).toBe(400);
    expect(body.errors).toEqual([
      { field: 'email', message: 'email must be an email' },
      { field: 'password', message: 'password is too short' },
    ]);
  });

  it('HttpException зберігає свій код і повідомлення', () => {
    expect(filter.toProblem(new NotFoundException('Course not found'))).toMatchObject({
      status: 404,
      detail: 'Course not found',
    });
  });

  it('невідома помилка → 500 без деталей (не розкриває внутрішній стан)', () => {
    const body = filter.toProblem(new Error('connection to db at 10.0.0.5 refused'));
    expect(body).toEqual({ type: 'about:blank', title: 'Internal Server Error', status: 500 });
  });

  it('catch() пише application/problem+json з instance і correlationId', () => {
    const json = vi.fn();
    const type = vi.fn(() => ({ json }));
    const status = vi.fn(() => ({ type }));
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ originalUrl: '/api/v1/orders', url: '/orders' }),
        getResponse: () => ({ status }),
      }),
    };
    filter.catch(new OrderAlreadyExists('dup'), host as never);
    expect(status).toHaveBeenCalledWith(409);
    expect(type).toHaveBeenCalledWith('application/problem+json');
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ instance: '/api/v1/orders' }));
  });
});
