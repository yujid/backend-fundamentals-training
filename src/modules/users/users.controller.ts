import {
  applyDecorators,
  Controller,
  Get,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Access } from '@/core/http/access.decorator';
import { ApiError } from '@/core/http/api-error';
import { ApiErrors } from '@/core/http/api-responses';
import { profileIdPattern, UserProfileDto } from './user-profile.dto';
import { UsersService } from './users.service';

function ProfileRead() {
  return applyDecorators(
    Access({ permission: 'users', action: 'read', profileRead: true }),
    ApiParam({
      name: 'userId',
      schema: { type: 'string', pattern: profileIdPattern.source },
    }),
    ApiErrors(400, 404, 429),
  );
}

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get(':userId')
  @ProfileRead()
  @ApiOkResponse({ type: UserProfileDto })
  profile(@Param('userId') id: string) {
    return this.users.profile(id);
  }

  @Get(':userId/photo')
  @ProfileRead()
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
