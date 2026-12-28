import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedRequest } from '@/core/http/decorators/access.decorator';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import { RbacAction } from './decorators/rbac-action.decorator';
import { GrantDto, GrantResponse } from './dto/grant.dto';
import { PermissionDto, PermissionResponse } from './dto/permission.dto';
import { RoleDto, RoleResponse } from './dto/role.dto';
import { UserRolesDto, UserRolesResponse } from './dto/user-roles.dto';
import { Grant } from './entities/grant.entity';
import { Permission } from './entities/permission.entity';
import { Role } from './entities/role.entity';
import { RbacAdminService } from './services/rbac-admin.service';

@ApiTags('RBAC')
@Controller('admin/rbac')
export class RbacController {
  constructor(private readonly admin: RbacAdminService) {}

  @Get('roles')
  @RbacAction('manage', { entity: 'role' })
  @ApiOkResponse({ type: [RoleResponse] })
  roles() {
    return this.admin.roles();
  }

  @Post('roles')
  @RbacAction('manage', { entity: 'role' })
  @ApiCreatedResponse({ type: RoleResponse })
  @ApiErrors(400, 409)
  createRole(@Req() request: AuthenticatedRequest, @Body() body: RoleDto) {
    return this.admin.saveRole(request, body);
  }

  @Put('roles/:roleId')
  @RbacAction('manage', { entity: 'role' })
  @ApiOkResponse({ type: RoleResponse })
  @ApiErrors(400, 404, 409)
  replaceRole(
    @Req() request: AuthenticatedRequest,
    @Param('roleId', ParseUUIDPipe) id: string,
    @Body() body: RoleDto,
  ) {
    return this.admin.saveRole(request, body, id);
  }

  @Delete('roles/:roleId')
  @RbacAction('manage', { entity: 'role' })
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deleteRole(
    @Req() request: AuthenticatedRequest,
    @Param('roleId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Role, id);
  }

  @Get('permissions')
  @RbacAction('manage', { entity: 'permission' })
  @ApiOkResponse({ type: [PermissionResponse] })
  permissions() {
    return this.admin.permissions();
  }

  @Post('permissions')
  @RbacAction('manage', { entity: 'permission' })
  @ApiCreatedResponse({ type: PermissionResponse })
  @ApiErrors(400, 409)
  createPermission(
    @Req() request: AuthenticatedRequest,
    @Body() body: PermissionDto,
  ) {
    return this.admin.savePermission(request, body);
  }

  @Put('permissions/:permissionId')
  @RbacAction('manage', { entity: 'permission' })
  @ApiOkResponse({ type: PermissionResponse })
  @ApiErrors(400, 404, 409)
  replacePermission(
    @Req() request: AuthenticatedRequest,
    @Param('permissionId', ParseUUIDPipe) id: string,
    @Body() body: PermissionDto,
  ) {
    return this.admin.savePermission(request, body, id);
  }

  @Delete('permissions/:permissionId')
  @RbacAction('manage', { entity: 'permission' })
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deletePermission(
    @Req() request: AuthenticatedRequest,
    @Param('permissionId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Permission, id);
  }

  @Get('grants')
  @RbacAction('manage', { entity: 'grant' })
  @ApiOkResponse({ type: [GrantResponse] })
  grants() {
    return this.admin.grants();
  }

  @Post('grants')
  @RbacAction('manage', { entity: 'grant' })
  @ApiCreatedResponse({ type: GrantResponse })
  @ApiErrors(400, 404, 409)
  createGrant(@Req() request: AuthenticatedRequest, @Body() body: GrantDto) {
    return this.admin.saveGrant(request, body);
  }

  @Put('grants/:grantId')
  @RbacAction('manage', { entity: 'grant' })
  @ApiOkResponse({ type: GrantResponse })
  @ApiErrors(400, 404, 409)
  replaceGrant(
    @Req() request: AuthenticatedRequest,
    @Param('grantId', ParseUUIDPipe) id: string,
    @Body() body: GrantDto,
  ) {
    return this.admin.saveGrant(request, body, id);
  }

  @Delete('grants/:grantId')
  @RbacAction('manage', { entity: 'grant' })
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrors(400, 404, 409)
  deleteGrant(
    @Req() request: AuthenticatedRequest,
    @Param('grantId', ParseUUIDPipe) id: string,
  ) {
    return this.admin.remove(request, Grant, id);
  }

  @Get('users/:userId/roles')
  @RbacAction('manage', { entity: 'user' })
  @ApiOkResponse({ type: UserRolesResponse })
  @ApiErrors(400, 404)
  userRoles(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.admin.userRoles(userId);
  }

  @Put('users/:userId/roles')
  @RbacAction('manage', { entity: 'user' })
  @ApiOkResponse({ type: UserRolesResponse })
  @ApiErrors(400, 404, 409)
  replaceUserRoles(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UserRolesDto,
  ) {
    return this.admin.replaceUserRoles(request, userId, body.roleIds);
  }
}
