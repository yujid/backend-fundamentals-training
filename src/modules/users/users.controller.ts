import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { userIdPattern } from '@/core/http/access-rule';
import { ApiError } from '@/core/http/api-error';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import { UserAction } from './decorators/user-action.decorator';
import { UserProfileDto } from './dto/user-profile.dto';
import { UsersService } from './services/users.service';

@ApiTags('Users')
@ApiParam({
  name: 'userId',
  schema: { type: 'string', pattern: userIdPattern.source },
})
@ApiErrors(400, 404, 429)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get(':userId')
  @UserAction('read', { foreign: 'read_any' })
  @ApiOkResponse({ type: UserProfileDto })
  profile(@Param('userId') id: string) {
    return this.users.profile(id);
  }

  @Get(':userId/photo')
  @UserAction('read', { foreign: 'read_any' })
  @ApiOkResponse({
    content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
    headers: {
      'X-Content-Type-Options': {
        schema: { type: 'string', example: 'nosniff' },
      },
      'Cache-Control': {
        schema: { type: 'string', example: 'private, max-age=300' },
      },
    },
  })
  async photo(
    @Param('userId') id: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const result = await this.users.photo(id);

    if (result.status !== 'found') {
      request.photoError =
        result.status === 'not_found'
          ? 'object_missing'
          : 'storage_unavailable';

      throw new ApiError(503, 'photo_unavailable');
    }

    return reply
      .type('image/webp')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=300')
      .send(result.stream);
  }
}
